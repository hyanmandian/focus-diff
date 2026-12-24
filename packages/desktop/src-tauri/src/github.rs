use std::collections::{HashMap, VecDeque};
use std::io::Read;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use crate::i18n::tr;
use crate::sync::Locked;

const KEYCHAIN_SERVICE: &str = "com.focusdiff.app";
const KEYCHAIN_ACCOUNT: &str = "github";
const API: &str = "https://api.github.com";
const SCOPES: &str = "repo read:org read:user";
const CLIENT_ID: Option<&str> = option_env!("FOCUS_DIFF_GITHUB_CLIENT_ID");

#[derive(Default)]
pub struct Auth {
    token: Mutex<Option<String>>,
    source: Mutex<Option<Source>>,
    login: Mutex<Option<String>>,
    etags: Mutex<Etags>,
    recent: Mutex<Recent>,
    pauses: Mutex<Pauses>,
    writing: Mutex<()>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Spent {
    Graphql,
    Rest,
    Everything,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Limit {
    wait: Duration,
    spent: Spent,
}

#[derive(Default)]
struct Pauses {
    graphql: Option<Instant>,
    rest: Option<Instant>,
}

impl Pauses {
    fn add(&mut self, limit: Limit) {
        let until = Some(Instant::now() + limit.wait);
        if limit.spent != Spent::Rest {
            self.graphql = self.graphql.max(until);
        }
        if limit.spent != Spent::Graphql {
            self.rest = self.rest.max(until);
        }
    }

    fn left(&self, path: &str) -> Option<Duration> {
        let until = if path == "/graphql" { self.graphql } else { self.rest };
        until.and_then(|until| until.checked_duration_since(Instant::now())).filter(|left| !left.is_zero())
    }
}

const UNSAID_WAIT: Duration = Duration::from_secs(60);
const LONGEST_PAUSE: Duration = Duration::from_secs(3600);
const WORTH_WAITING: Duration = Duration::from_secs(10);

fn says_limited(message: &str) -> bool {
    let message = message.to_lowercase();
    ["rate limit", "too quickly", "abuse detection"].iter().any(|said| message.contains(said))
}

fn limit_of(path: &str, status: u16, text: &str, header: impl Fn(&str) -> Option<String>, now: u64) -> Option<Limit> {
    let number = |name: &str| header(name).and_then(|v| v.trim().parse::<u64>().ok());
    let retry_after = number("retry-after");
    let used_up = number("x-ratelimit-remaining") == Some(0);
    let limited = match status {
        429 => true,
        403 => retry_after.is_some() || used_up || serde_json::from_str::<Value>(text).is_ok_and(|v| v["message"].as_str().is_some_and(says_limited)),
        200 if path == "/graphql" && (text.contains("RATE_LIMIT") || says_limited(text)) => serde_json::from_str::<Value>(text).is_ok_and(|v| {
            v["errors"].as_array().is_some_and(|errors| {
                errors.iter().any(|e| e["type"].as_str().is_some_and(|t| t.starts_with("RATE_LIMIT")) || e["message"].as_str().is_some_and(says_limited))
            })
        }),
        _ => false,
    };
    if !limited {
        return None;
    }
    let reset = number("x-ratelimit-reset").filter(|_| used_up).map(|at| at.saturating_sub(now));
    let wait = retry_after.or(reset).map_or(UNSAID_WAIT, Duration::from_secs).clamp(Duration::from_secs(1), LONGEST_PAUSE);
    let spent = match (retry_after, reset) {
        (None, Some(_)) if path == "/graphql" => Spent::Graphql,
        (None, Some(_)) => Spent::Rest,
        _ => Spent::Everything,
    };
    Some(Limit { wait, spent })
}

fn limited(left: Duration) -> (u16, String) {
    let minutes = left.as_secs().div_ceil(60).max(1);
    let message = tr!("GitHub's request limit was reached. It frees up in about {minutes} min.", "O limite de pedidos do GitHub acabou. Ele volta em cerca de {minutes} min.");
    (429, serde_json::json!({ "message": message }).to_string())
}

#[derive(Default)]
struct Recent {
    entries: HashMap<String, (Instant, u16, String)>,
    bytes: usize,
}

impl Recent {
    const FOR: Duration = Duration::from_secs(120);
    const BUDGET: usize = 32 * 1024 * 1024;

    fn get(&mut self, key: &str) -> Option<(u16, String)> {
        let (at, status, body) = self.entries.get(key)?;
        if at.elapsed() < Self::FOR {
            return Some((*status, body.clone()));
        }
        let (_, _, body) = self.entries.remove(key)?;
        self.bytes -= body.len();
        None
    }

    fn put(&mut self, key: String, status: u16, body: String) {
        self.entries.retain(|_, (at, _, _)| at.elapsed() < Self::FOR);
        self.bytes = self.entries.values().map(|(_, _, b)| b.len()).sum();
        if self.bytes + body.len() > Self::BUDGET {
            return;
        }
        self.bytes += body.len();
        self.entries.insert(key, (Instant::now(), status, body));
    }

    fn clear(&mut self) {
        *self = Recent::default();
    }
}

fn is_query(body: Option<&str>) -> bool {
    body.and_then(|b| serde_json::from_str::<Value>(b).ok())
        .and_then(|v| v["query"].as_str().map(|q| q.trim_start().to_string()))
        .is_some_and(|q| q.starts_with("query") || q.starts_with('{'))
}

#[derive(Default)]
struct Etags {
    entries: HashMap<String, (String, String)>,
    order: VecDeque<String>,
    bytes: usize,
}

impl Etags {
    const BUDGET: usize = 16 * 1024 * 1024;
    const LARGEST: usize = 4 * 1024 * 1024;

    fn get(&self, key: &str) -> Option<&(String, String)> {
        self.entries.get(key)
    }

    fn put(&mut self, key: String, etag: String, body: String) {
        if body.len() > Self::LARGEST {
            return;
        }
        if let Some((_, old)) = self.entries.remove(&key) {
            self.bytes -= old.len();
            self.order.retain(|k| *k != key);
        }
        self.bytes += body.len();
        self.order.push_back(key.clone());
        self.entries.insert(key, (etag, body));
        while self.bytes > Self::BUDGET {
            let Some(oldest) = self.order.pop_front() else { break };
            if let Some((_, body)) = self.entries.remove(&oldest) {
                self.bytes -= body.len();
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Keychain,
    Gh,
}

#[derive(Serialize)]
#[expect(clippy::struct_excessive_bools, reason = "the sign-in facts the pages show")]
pub struct Status {
    pub signed_in: bool,
    pub source: Option<Source>,
    pub login: Option<String>,
    pub device_flow: bool,
    pub gh_available: bool,
    pub gh_signed_in: bool,
}

pub(crate) fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(30)))
            .http_status_as_error(false)
            .user_agent(concat!("FocusDiff/", env!("CARGO_PKG_VERSION")))
            .build()
            .into()
    })
}

pub fn name_ok(name: &str) -> bool {
    !name.is_empty() && name.len() <= 100 && name != "." && name != ".." && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

pub fn repo_ok(repo: &str) -> bool {
    repo.split_once('/').is_some_and(|(owner, name)| name_ok(owner) && name_ok(name))
}

fn keychain() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())
}

fn gh_path() -> Option<String> {
    static KNOWN: Mutex<Option<String>> = Mutex::new(None);
    let mut known = KNOWN.held();
    if !known.as_ref().is_some_and(|path| std::path::Path::new(path).exists()) {
        *known = look_for_gh();
    }
    known.clone()
}

fn look_for_gh() -> Option<String> {
    let found = crate::ai::find_in(crate::ai::search_path(), &["gh"]).map(|p| p.to_string_lossy().into_owned());
    let candidates = if cfg!(windows) {
        vec!["gh.exe".to_string(), r"C:\Program Files\GitHub CLI\gh.exe".to_string()]
    } else {
        vec![
            "/opt/homebrew/bin/gh".to_string(),
            "/usr/local/bin/gh".to_string(),
            "/usr/bin/gh".to_string(),
            "/home/linuxbrew/.linuxbrew/bin/gh".to_string(),
        ]
    };
    found.into_iter().chain(candidates).find(|p| {
        crate::ai::run_with_limit(Command::new(p).arg("--version"), None, Duration::from_secs(10)).is_ok_and(|o| o.status_ok)
    })
}

fn gh_token() -> Result<String, String> {
    let gh = gh_path().ok_or_else(|| tr!("The GitHub CLI isn't installed", "O GitHub CLI não está instalado"))?;
    gh_token_from(&gh)
}

fn gh_token_from(gh: &str) -> Result<String, String> {
    let output = crate::ai::run_with_limit(Command::new(gh).args(["auth", "token", "--hostname", "github.com"]), None, Duration::from_secs(20)).map_err(|e| {
        crate::diagnostics::write("auth", &format!("gh auth token: {e}"));
        tr!("The GitHub CLI didn't answer. Try again, or use a token.", "O GitHub CLI não respondeu. Tente de novo ou use um token.")
    })?;
    let token = output.stdout.trim().to_string();
    if !output.status_ok || token.is_empty() {
        crate::diagnostics::write("auth", "gh auth token answered without a token");
        return Err(tr!("The GitHub CLI isn't signed in: run `gh auth login`", "O GitHub CLI não está conectado: rode `gh auth login`"));
    }
    Ok(token)
}

impl Auth {
    fn token(&self) -> Result<String, String> {
        if let Some(token) = self.token.held().clone() {
            return Ok(token);
        }
        let source = *self.source.held();
        let token = if source == Some(Source::Gh) {
            gh_token()?
        } else {
            let token = keychain()?.get_password().map_err(|_| tr!("Not signed in to GitHub", "Você não está conectado ao GitHub"))?;
            *self.source.held() = Some(Source::Keychain);
            token
        };
        *self.token.held() = Some(token.clone());
        Ok(token)
    }

    pub fn token_for_git(&self) -> Result<String, String> {
        self.token()
    }

    pub fn set_source(&self, source: Option<Source>) {
        *self.source.held() = source;
        *self.token.held() = None;
        *self.login.held() = None;
        *self.etags.held() = Etags::default();
        *self.pauses.held() = Pauses::default();
        self.recent.held().clear();
    }

    pub fn login(&self) -> Result<Option<String>, String> {
        if let Some(login) = self.login.held().clone() {
            return Ok(Some(login));
        }
        if self.token().is_err() {
            return Ok(None);
        }
        let (status, body) = self.request("GET", "/user", None, None)?;
        match status {
            200 => {
                let login = serde_json::from_str::<Value>(&body).ok().and_then(|v| v["login"].as_str().map(String::from));
                login.clone_into(&mut self.login.held());
                Ok(login)
            }
            401 => Ok(None),
            _ => Err(tr!("GitHub returned {status}", "O GitHub respondeu {status}")),
        }
    }

    pub fn status(&self) -> Status {
        let login = self.login().ok().flatten();
        let gh = gh_path();
        let gh_signed_in = match (&gh, &login) {
            (Some(gh), None) => gh_token_from(gh).is_ok(),
            (Some(_), Some(_)) => *self.source.held() == Some(Source::Gh),
            (None, _) => false,
        };
        Status {
            signed_in: login.is_some(),
            source: if login.is_some() { *self.source.held() } else { None },
            login,
            device_flow: CLIENT_ID.is_some(),
            gh_available: gh.is_some(),
            gh_signed_in,
        }
    }

    pub fn use_gh(&self) -> Result<(), String> {
        gh_token()?;
        self.set_source(Some(Source::Gh));
        Ok(())
    }

    pub fn use_token(&self, token: &str) -> Result<(), String> {
        let token = token.trim();
        if token.is_empty() || token.chars().any(char::is_whitespace) {
            return Err(tr!("That doesn't look like a token", "Isso não parece um token"));
        }
        if call(token, "GET", "/user", None, None, None)?.status != 200 {
            return Err(tr!("GitHub didn't accept that token", "O GitHub não aceitou esse token"));
        }
        keychain()?.set_password(token).map_err(|e| e.to_string())?;
        self.set_source(Some(Source::Keychain));
        Ok(())
    }

    pub fn sign_out(&self) -> Result<(), String> {
        if *self.source.held() != Some(Source::Gh) {
            let _ = keychain()?.delete_credential();
        }
        self.set_source(None);
        Ok(())
    }

    pub fn request_for_page(&self, method: &str, path: &str, body: Option<&str>, accept: Option<&str>) -> Result<(u16, String), String> {
        if !page_may_ask(method, path) {
            return Err("Bad request".into());
        }
        let read = method == "GET" || (method == "POST" && ((path == "/graphql" && is_query(body)) || path == "/markdown"));
        if !read {
            let _one_at_a_time = self.writing.held();
            self.recent.held().clear();
            let sent = self.request(method, path, body, accept)?;
            return match self.pause_left(path) {
                Some(left) if sent.0 == 429 && left <= WORTH_WAITING => {
                    std::thread::sleep(left);
                    self.request(method, path, body, accept)
                }
                _ => Ok(sent),
            };
        }
        let key = format!("{method} {path} {} {}", accept.unwrap_or(""), body.unwrap_or(""));
        if let Some(hit) = self.recent.held().get(&key) {
            return Ok(hit);
        }
        let (status, text) = self.request(method, path, body, accept)?;
        if status == 200 {
            self.recent.held().put(key, status, text.clone());
        }
        Ok((status, text))
    }

    pub fn pause_left(&self, path: &str) -> Option<Duration> {
        self.pauses.held().left(path)
    }

    pub fn request(&self, method: &str, path: &str, body: Option<&str>, accept: Option<&str>) -> Result<(u16, String), String> {
        if let Some(left) = self.pause_left(path) {
            return Ok(limited(left));
        }
        self.with_token(|token| self.call_tagged(token, method, path, body, accept))
    }

    pub fn get_bytes(&self, path: &str, accept: &str, largest: usize) -> Result<(u16, Vec<u8>), String> {
        self.with_token(|token| call_bytes(token, path, accept, largest))
    }

    fn with_token<T>(&self, call: impl Fn(&str) -> Result<(u16, T), String>) -> Result<(u16, T), String> {
        let (status, answer) = call(&self.token()?)?;
        if status == 401 && *self.source.held() == Some(Source::Gh) {
            *self.token.held() = None;
            return call(&self.token()?);
        }
        Ok((status, answer))
    }

    pub fn redirect(&self, path: &str) -> Result<(u16, Option<String>), String> {
        let response = api(agent().get(api_url(path)?), &self.token()?, "application/vnd.github+json").config().max_redirects(0).build().call().map_err(unreachable)?;
        let location = response.headers().get("location").and_then(|v| v.to_str().ok()).map(String::from);
        Ok((response.status().as_u16(), location))
    }

    fn call_tagged(&self, token: &str, method: &str, path: &str, body: Option<&str>, accept: Option<&str>) -> Result<(u16, String), String> {
        if method != "GET" {
            return Ok(self.heed(path, call(token, method, path, body, accept, None)?));
        }
        let key = format!("{}\n{path}", accept.unwrap_or(""));
        let known = self.etags.held().get(&key).cloned();
        let mut reply = call(token, method, path, None, accept, known.as_ref().map(|(etag, _)| etag.as_str()))?;
        if reply.status == 304
            && let Some((_, body)) = known {
                return Ok((200, body));
            }
        if let (200, Some(etag)) = (reply.status, reply.etag.take()) {
            self.etags.held().put(key, etag, reply.text.clone());
        }
        Ok(self.heed(path, reply))
    }

    fn heed(&self, path: &str, reply: Reply) -> (u16, String) {
        let Some(limit) = reply.limit else { return (reply.status, reply.text) };
        self.pauses.held().add(limit);
        let what = if path == "/graphql" { "GraphQL" } else { "REST" };
        crate::diagnostics::write("github", &format!("{what} limit reached (status {}): pausing {:?} for {}s", reply.status, limit.spent, limit.wait.as_secs()));
        limited(limit.wait)
    }
}

pub(crate) fn path_ok(path: &str) -> bool {
    path.starts_with('/') && !path.starts_with("//") && !path.contains('\\')
}

fn page_may_ask(method: &str, path: &str) -> bool {
    let route = path.split(['?', '#']).next().unwrap_or(path);
    let plain = path_ok(path) && !route.split('/').any(|part| matches!(part.to_ascii_lowercase().replace("%2e", ".").as_str(), "." | ".."));
    let repos = route.strip_prefix("/repos/").is_some_and(|rest| !rest.is_empty());
    plain
        && match method {
            "GET" => repos || route == "/emojis",
            "POST" => repos || route == "/graphql" || route == "/markdown",
            "PUT" | "PATCH" | "DELETE" => repos,
            _ => false,
        }
}

pub(crate) fn https_host(url: &str) -> Option<String> {
    let host = url.strip_prefix("https://")?.split(['/', '?', '#']).next()?.to_ascii_lowercase();
    (!host.is_empty() && !host.contains(['@', ':', '\\'])).then_some(host)
}

fn api_url(path: &str) -> Result<String, String> {
    if path_ok(path) { Ok(format!("{API}{path}")) } else { Err("Bad request".into()) }
}

fn api<B>(request: ureq::RequestBuilder<B>, token: &str, accept: &str) -> ureq::RequestBuilder<B> {
    request.header("Authorization", &format!("Bearer {token}")).header("Accept", accept).header("X-GitHub-Api-Version", "2022-11-28")
}

fn unreachable(e: ureq::Error) -> String {
    tr!("Couldn't reach GitHub: {e}", "Não foi possível falar com o GitHub: {e}")
}

struct Reply {
    status: u16,
    text: String,
    etag: Option<String>,
    limit: Option<Limit>,
}

fn call(token: &str, method: &str, path: &str, body: Option<&str>, accept: Option<&str>, if_none_match: Option<&str>) -> Result<Reply, String> {
    let url = api_url(path)?;
    let accept = accept.unwrap_or("application/vnd.github+json");
    let agent = agent();
    let response = match (method, body) {
        ("GET", _) => {
            let request = api(agent.get(&url), token, accept);
            match if_none_match {
                Some(etag) => request.header("If-None-Match", etag).call(),
                None => request.call(),
            }
        }
        ("DELETE", None) => api(agent.delete(&url), token, accept).call(),
        (_, body) => {
            let request = match method {
                "POST" => agent.post(&url),
                "PATCH" => agent.patch(&url),
                "PUT" => agent.put(&url),
                "DELETE" => agent.delete(&url).force_send_body(),
                _ => return Err("Bad request".into()),
            };
            api(request, token, accept).header("Content-Type", "application/json").send(body.unwrap_or(""))
        }
    }
    .map_err(unreachable)?;
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).map(String::from);
    let mut text = String::new();
    response
        .into_body()
        .into_reader()
        .take(64 * 1024 * 1024)
        .read_to_string(&mut text)
        .map_err(|e| e.to_string())?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or_default();
    let limit = limit_of(path, status, &text, header, now);
    Ok(Reply { status, text, etag: header("etag"), limit })
}

fn call_bytes(token: &str, path: &str, accept: &str, largest: usize) -> Result<(u16, Vec<u8>), String> {
    let response = api(agent().get(api_url(path)?), token, accept).call().map_err(unreachable)?;
    let status = response.status().as_u16();
    let mut bytes = Vec::new();
    response.into_body().into_reader().take(largest as u64 + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() > largest {
        return Err(tr!("The file is too large to show", "O arquivo é grande demais para mostrar"));
    }
    Ok((status, bytes))
}

#[derive(Serialize)]
#[expect(clippy::struct_field_names, reason = "GitHub's names for the device flow's fields")]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub interval: u64,
    pub expires_in: u64,
}

pub fn device_start() -> Result<DeviceCode, String> {
    let client_id = CLIENT_ID.ok_or_else(|| tr!("Signing in with GitHub isn't set up in this build", "Entrar com o GitHub não está configurado nesta versão"))?;
    let response = agent()
        .post("https://github.com/login/device/code")
        .header("Accept", "application/json")
        .send_form([("client_id", client_id), ("scope", SCOPES)])
        .map_err(unreachable)?;
    let v: Value = response.into_body().read_json().map_err(|e| e.to_string())?;
    Ok(DeviceCode {
        device_code: v["device_code"].as_str().ok_or_else(|| tr!("GitHub didn't send a code", "O GitHub não mandou um código"))?.to_string(),
        user_code: v["user_code"].as_str().ok_or_else(|| tr!("GitHub didn't send a code", "O GitHub não mandou um código"))?.to_string(),
        verification_uri: v["verification_uri"].as_str().unwrap_or("https://github.com/login/device").to_string(),
        interval: v["interval"].as_u64().unwrap_or(5),
        expires_in: v["expires_in"].as_u64().unwrap_or(900),
    })
}

static DEVICE_TRIES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub const DEVICE_CANCELLED: &str = "cancelled";

pub fn device_cancel() {
    DEVICE_TRIES.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

fn device_cancelled(this: u64, wait: Duration) -> bool {
    let until = Instant::now() + wait;
    while Instant::now() < until {
        if DEVICE_TRIES.load(std::sync::atomic::Ordering::SeqCst) != this {
            return true;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    DEVICE_TRIES.load(std::sync::atomic::Ordering::SeqCst) != this
}

pub fn device_finish(auth: &Auth, device_code: &str, mut interval: u64, expires_in: u64) -> Result<(), String> {
    let client_id = CLIENT_ID.ok_or_else(|| tr!("Signing in with GitHub isn't set up in this build", "Entrar com o GitHub não está configurado nesta versão"))?;
    let this = DEVICE_TRIES.load(std::sync::atomic::Ordering::SeqCst);
    let deadline = Instant::now() + Duration::from_secs(expires_in);
    while Instant::now() < deadline {
        if device_cancelled(this, Duration::from_secs(interval)) {
            return Err(DEVICE_CANCELLED.into());
        }
        let response = agent()
            .post("https://github.com/login/oauth/access_token")
            .header("Accept", "application/json")
            .send_form([
                ("client_id", client_id),
                ("device_code", device_code),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ])
            .map_err(unreachable)?;
        let v: Value = response.into_body().read_json().map_err(|e| e.to_string())?;
        if let Some(token) = v["access_token"].as_str() {
            keychain()?.set_password(token).map_err(|e| e.to_string())?;
            auth.set_source(Some(Source::Keychain));
            return Ok(());
        }
        match v["error"].as_str() {
            Some("authorization_pending") => {}
            Some("slow_down") => interval += 5,
            Some("expired_token") => return Err(tr!("The code expired: start again", "O código expirou: comece de novo")),
            Some("access_denied") => return Err(tr!("Signing in was cancelled on GitHub", "A entrada foi cancelada no GitHub")),
            Some(other) => return Err(format!("GitHub: {other}")),
            None => return Err(tr!("Unexpected reply from GitHub", "Resposta inesperada do GitHub")),
        }
    }
    Err(tr!("The code expired: start again", "O código expirou: comece de novo"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cancelled_sign_in_stops_waiting() {
        let this = DEVICE_TRIES.load(std::sync::atomic::Ordering::SeqCst);
        assert!(!device_cancelled(this, Duration::from_millis(10)));
        device_cancel();
        assert!(device_cancelled(this, Duration::from_secs(5)));
    }

    fn limit(path: &str, status: u16, text: &str, headers: &[(&str, &str)]) -> Option<Limit> {
        limit_of(path, status, text, |name| headers.iter().find(|(n, _)| *n == name).map(|(_, v)| (*v).to_string()), 1_000)
    }

    #[test]
    fn graphql_says_its_limit_with_a_200() {
        let said = r#"{"errors":[{"type":"RATE_LIMITED","message":"API rate limit exceeded for user ID 1."}]}"#;
        let used_up = [("x-ratelimit-remaining", "0"), ("x-ratelimit-reset", "1300")];
        assert_eq!(limit("/graphql", 200, said, &used_up), Some(Limit { wait: Duration::from_secs(300), spent: Spent::Graphql }));
        assert_eq!(limit("/graphql", 200, r#"{"data":null,"errors":[{"message":"was submitted too quickly"}]}"#, &[]), Some(Limit { wait: UNSAID_WAIT, spent: Spent::Everything }));
        let quoted = r#"{"data":{"node":{"body":"we got RATE_LIMITED, a rate limit"}}}"#;
        assert_eq!(limit("/graphql", 200, quoted, &used_up), None, "a comment about limits isn't one");
    }

    #[test]
    fn rest_limits_wait_for_as_long_as_github_says() {
        assert_eq!(limit("/repos/a/b", 403, "{}", &[("retry-after", "7")]), Some(Limit { wait: Duration::from_secs(7), spent: Spent::Everything }));
        assert_eq!(limit("/repos/a/b", 403, "{}", &[("x-ratelimit-remaining", "0"), ("x-ratelimit-reset", "9999999")]), Some(Limit { wait: LONGEST_PAUSE, spent: Spent::Rest }));
        assert_eq!(limit("/repos/a/b", 403, r#"{"message":"You have exceeded a secondary rate limit"}"#, &[]), Some(Limit { wait: UNSAID_WAIT, spent: Spent::Everything }));
        assert_eq!(limit("/repos/a/b", 429, "", &[]).map(|l| l.wait), Some(UNSAID_WAIT));
        assert_eq!(limit("/repos/a/b", 403, r#"{"message":"Resource not accessible"}"#, &[("x-ratelimit-remaining", "12")]), None);
    }

    #[test]
    fn a_pause_stops_only_what_ran_out_and_answers_without_asking_github() {
        let auth = Auth { token: Mutex::new(Some("t".into())), ..Auth::default() };
        auth.pauses.held().add(Limit { wait: Duration::from_secs(90), spent: Spent::Graphql });
        assert!(auth.pause_left("/repos/a/b").is_none());
        let (status, body) = crate::i18n::in_locale(crate::i18n::Locale::En, || auth.request("POST", "/graphql", Some("{}"), None)).unwrap();
        assert_eq!(status, 429);
        assert!(body.contains("in about 2 min"), "{body}");
        auth.pauses.held().add(Limit { wait: Duration::from_secs(1), spent: Spent::Everything });
        assert!(auth.pause_left("/repos/a/b").is_some());
        assert!(auth.pause_left("/graphql").is_some_and(|left| left > Duration::from_secs(60)), "a shorter pause doesn't cut a longer one");
    }

    #[test]
    fn hosts_of_https_addresses() {
        assert_eq!(https_host("https://X.GitHubUserContent.com/a?b").as_deref(), Some("x.githubusercontent.com"));
        for bad in ["http://github.com/", "https://", "https://user@github.com/", "https://github.com:8443/", "https://evil.com\\.github.com/"] {
            assert_eq!(https_host(bad), None, "{bad}");
        }
    }

    #[test]
    fn pages_ask_only_what_the_app_uses() {
        for (method, path) in [
            ("GET", "/repos/acme/web/pulls/7/files?per_page=100&page=2"),
            ("GET", "/repos/acme/web/compare/a1...b2?per_page=1"),
            ("GET", "/emojis"),
            ("POST", "/graphql"),
            ("POST", "/markdown"),
            ("POST", "/repos/acme/web/issues/7/comments"),
            ("PUT", "/repos/acme/web/pulls/7/merge"),
            ("PATCH", "/repos/acme/web/issues/7"),
            ("DELETE", "/repos/octo/web/git/refs/heads/feature/x"),
        ] {
            assert!(page_may_ask(method, path), "{method} {path}");
        }
        for (method, path) in [
            ("GET", "/user"),
            ("GET", "/user/emails"),
            ("GET", "/repos/"),
            ("GET", "/repos/../user"),
            ("GET", "/repos/acme/%2E%2e/user"),
            ("GET", "/repos/acme/./web"),
            ("GET", "//api.example.com/repos/acme/web"),
            ("GET", "repos/acme/web"),
            ("GET", "/graphql"),
            ("POST", "/user/repos"),
            ("POST", "/emojis"),
            ("DELETE", "/graphql"),
            ("PATCH", "/markdown"),
            ("HEAD", "/repos/acme/web"),
            ("get", "/repos/acme/web"),
            ("OPTIONS", "/repos/acme/web"),
            ("DELETE", "/authorizations/1"),
            ("PUT", "/user/starred/acme/web"),
        ] {
            assert!(!page_may_ask(method, path), "{method} {path}");
        }
        let auth = Auth { token: Mutex::new(Some(format!("ghp_{}", "Z".repeat(36)))), ..Auth::default() };
        assert_eq!(auth.request_for_page("GET", "/user", None, None), Err("Bad request".into()));
        assert_eq!(auth.request_for_page("TRACE", "/repos/acme/web", None, None), Err("Bad request".into()));
    }

    #[test]
    fn repository_names() {
        assert!(repo_ok("acme/web.site") && repo_ok("acme/.github") && repo_ok("focus-diff/focus_diff"));
        for bad in ["acme", "acme/", "/web", "acme/..", "../web", "acme/web/x", "acme/a b", "acme/a\\b"] {
            assert!(!repo_ok(bad), "{bad}");
        }
    }
}
