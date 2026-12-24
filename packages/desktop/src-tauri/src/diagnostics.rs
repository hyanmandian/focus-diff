use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, TryLockError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::sync::Locked;

const FILE: &str = "focus-diff.log";
const OLD: &str = "focus-diff.old.log";
const ERRORS: &str = if cfg!(debug_assertions) { "errors-dev.json" } else { "errors.json" };
const RUNNING: &str = if cfg!(debug_assertions) { "running-dev" } else { "running" };
const MOST_ERRORS: usize = 200;
const MOST_STEPS: usize = 30;
const SAVE_EVERY: Duration = Duration::from_secs(5);
const LARGEST: u64 = 512 * 1024;
const LONGEST: usize = 4000;
const ISSUES: &str = "https://github.com/hyanmandian/focus-diff/issues/new";

static PATH: OnceLock<PathBuf> = OnceLock::new();
static WRITING: Mutex<()> = Mutex::new(());
static STEPS: Mutex<VecDeque<String>> = Mutex::new(VecDeque::new());
static BOOK: Mutex<Option<Book>> = Mutex::new(None);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Problem {
    id: String,
    kind: String,
    window: String,
    message: String,
    stack: String,
    count: u64,
    first_at: String,
    last_at: String,
    versions: Vec<String>,
    system: String,
    steps: Vec<String>,
}

struct Book {
    file: PathBuf,
    version: String,
    problems: Vec<Problem>,
    saved: Option<Instant>,
}

pub struct Seen<'a> {
    pub kind: &'a str,
    pub window: &'a str,
    pub message: &'a str,
    pub stack: &'a str,
}

fn fingerprint(kind: &str, window: &str, message: &str, stack: &str) -> String {
    static NUMBER: OnceLock<Regex> = OnceLock::new();
    let top = stack.split(" ⏎ ").map(str::trim).find(|line| !line.is_empty()).unwrap_or_default();
    let whole = format!("{kind}|{window}|{message}|{top}");
    crate::disk::name(&pattern(&NUMBER, r"\d+").replace_all(&whole, "N"))
}

impl Book {
    fn open(file: PathBuf, version: String) -> Book {
        let problems = fs::read_to_string(&file).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
        Book { file, version, problems, saved: None }
    }

    fn add(&mut self, seen: &Seen, steps: Vec<String>, at: &str) {
        let home = home();
        let message = clean(seen.message, home.as_deref());
        let stack = clean(seen.stack, home.as_deref());
        let window = seen.window.trim_end_matches(|c: char| c.is_ascii_digit()).trim_end_matches('-').to_string();
        let id = fingerprint(seen.kind, &window, &message, &stack);
        let mut problem = self.problems.iter().position(|p| p.id == id).map_or_else(
            || Problem { id, kind: seen.kind.into(), window, message: String::new(), stack: String::new(), count: 0, first_at: at.into(), last_at: String::new(), versions: vec![], system: String::new(), steps: vec![] },
            |at| self.problems.remove(at),
        );
        problem.count += 1;
        problem.message = message;
        problem.stack = stack;
        problem.last_at = at.into();
        problem.system = format!("{} {}", std::env::consts::OS, std::env::consts::ARCH);
        problem.steps = steps;
        if !problem.versions.contains(&self.version) {
            problem.versions.push(self.version.clone());
        }
        let often = problem.count > 3;
        self.problems.insert(0, problem);
        self.problems.truncate(MOST_ERRORS);
        if !often || self.saved.is_none_or(|saved| saved.elapsed() >= SAVE_EVERY) {
            self.save();
        }
    }

    fn save(&mut self) {
        self.saved = Some(Instant::now());
        let _ = crate::disk::write(&self.file, serde_json::to_string_pretty(&self.problems).unwrap_or_default());
    }
}

fn free<T>(lock: &Mutex<T>) -> Option<std::sync::MutexGuard<'_, T>> {
    match lock.try_lock() {
        Ok(held) => Some(held),
        Err(TryLockError::Poisoned(held)) => Some(held.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

fn steps() -> Vec<String> {
    free(&STEPS).map(|steps| steps.iter().cloned().collect()).unwrap_or_default()
}

pub fn problem(seen: &Seen) {
    let before = steps();
    write(seen.window, &format!("{}: {}{}", seen.kind, seen.message, if seen.stack.is_empty() { String::new() } else { format!("\n{}", seen.stack) }));
    if let Some(book) = BOOK.held().as_mut() {
        book.add(seen, before, &now());
    }
}

fn panicked(message: &str, stack: &str) {
    died("panic", message, stack);
}

#[cfg(target_os = "macos")]
fn exception(message: &str, stack: &str) {
    died("exception", message, stack);
}

fn died(kind: &str, message: &str, stack: &str) {
    let seen = Seen { kind, window: "app", message, stack };
    let before = steps();
    write(kind, message);
    if let Some(mut book) = free(&BOOK)
        && let Some(book) = book.as_mut()
    {
        book.add(&seen, before, &now());
        book.save();
    }
}

fn last_lines(log: &Path) -> Vec<String> {
    let text = fs::read(log).map(|bytes| String::from_utf8_lossy(&bytes).into_owned()).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(MOST_STEPS)..].iter().map(|line| (*line).to_string()).collect()
}

fn died_before(marker: &Path, log: &Path, book: &mut Book) {
    if let Ok(started) = fs::read_to_string(marker) {
        let seen = Seen { kind: "stopped", window: "app", message: "Focus Diff stopped without quitting: a crash, a force quit or the computer turning off", stack: "" };
        let mut steps = last_lines(log);
        steps.push(format!("it had started at {}", started.trim()));
        book.add(&seen, steps, &now());
    }
    let _ = fs::write(marker, now());
}

pub fn stop() {
    if let Some(book) = BOOK.held().as_mut() {
        book.save();
    }
    if let Some(dir) = PATH.get().and_then(|path| path.parent()) {
        let _ = fs::remove_file(dir.join(RUNNING));
    }
}

fn now() -> String {
    stamp(SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()))
}

pub fn start(app: &AppHandle) {
    let Ok(dir) = app.path().app_log_dir() else { return };
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let path = dir.join(FILE);
    let mut book = Book::open(dir.join(ERRORS), app.package_info().version.to_string());
    died_before(&dir.join(RUNNING), &path, &mut book);
    *BOOK.held() = Some(book);
    let _ = PATH.set(path);
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let at = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let said = info.payload().downcast_ref::<&str>().map(|s| (*s).to_string()).or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
        panicked(&format!("at {at}: {said}"), &std::backtrace::Backtrace::force_capture().to_string());
        previous(info);
    }));
    #[cfg(target_os = "macos")]
    exceptions::watch();
    write("start", &about(app));
}

#[cfg(target_os = "macos")]
pub use exceptions::expecting;

#[cfg(target_os = "macos")]
mod exceptions {
    use std::cell::Cell;
    use std::sync::OnceLock;

    use objc2::runtime::AnyObject;
    use objc2_foundation::NSException;

    type Preprocessor = unsafe extern "C" fn(*mut AnyObject) -> *mut AnyObject;

    static SYSTEM: OnceLock<Preprocessor> = OnceLock::new();

    thread_local! {
        static EXPECTED: Cell<bool> = const { Cell::new(false) };
    }

    pub fn expecting<T>(f: impl FnOnce() -> T) -> T {
        let outer = EXPECTED.replace(true);
        let result = f();
        EXPECTED.set(outer);
        result
    }

    unsafe extern "C" {
        fn objc_setExceptionPreprocessor(f: Preprocessor) -> Option<Preprocessor>;
    }

    pub fn watch() {
        // SAFETY: `seen` has the signature the Objective-C runtime asks for, and lives as long as the app.
        if let Some(system) = unsafe { objc_setExceptionPreprocessor(seen) } {
            let _ = SYSTEM.set(system);
        }
    }

    unsafe extern "C" fn seen(thrown: *mut AnyObject) -> *mut AnyObject {
        // SAFETY: what the runtime had before, given what the runtime gave.
        let thrown = SYSTEM.get().map_or(thrown, |system| unsafe { system(thrown) });
        if EXPECTED.get() {
            return thrown;
        }
        // SAFETY: the object being thrown, alive until it's caught.
        if let Some(exception) = unsafe { thrown.as_ref() }.and_then(AnyObject::downcast_ref::<NSException>) {
            let reason = exception.reason().map(|r| r.to_string()).unwrap_or_default();
            let stack: Vec<String> = exception.callStackSymbols().iter().map(|line| line.to_string()).collect();
            super::exception(&format!("{}: {reason}", exception.name()), &stack.join("\n"));
        }
        thrown
    }
}

fn about(app: &AppHandle) -> String {
    format!("Focus Diff {} on {} {}", app.package_info().version, std::env::consts::OS, std::env::consts::ARCH)
}

pub fn write(source: &str, message: &str) {
    if cfg!(any(debug_assertions, feature = "devctl")) {
        let _ = writeln!(std::io::stderr(), "[{source}] {message}");
    }
    let Some(path) = PATH.get() else { return };
    let line = format!("{} [{source}] {}\n", now(), clean(message, home().as_deref()));
    if let Some(mut steps) = free(&STEPS) {
        steps.push_back(line.trim_end().chars().take(300).collect());
        let extra = steps.len().saturating_sub(MOST_STEPS);
        steps.drain(..extra);
    }
    let _writing = WRITING.held();
    rotate(path);
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = file.write_all(line.as_bytes());
    }
}

fn rotate(path: &Path) {
    if fs::metadata(path).is_ok_and(|m| m.len() > LARGEST) {
        let _ = fs::rename(path, path.with_file_name(OLD));
    }
}

pub fn noted<T>(source: &str, result: Result<T, String>) -> Result<T, String> {
    if let Err(e) = &result {
        write(source, e);
    }
    result
}

fn home() -> Option<String> {
    std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).ok().filter(|h| h.len() > 1)
}

fn pattern(cell: &'static OnceLock<Regex>, source: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(source).expect("a valid pattern"))
}

const KEPT_HOSTS: [&str; 4] = ["github.com", "githubusercontent.com", "githubassets.com", "localhost"];

fn link(url: &str) -> String {
    let (scheme, rest) = url.split_once("://").unwrap_or(("", url));
    let host = rest.split(['/', '?', '#']).next().unwrap_or("").rsplit('@').next().unwrap_or("");
    let host = host.split(':').next().unwrap_or("");
    let ours = scheme == "tauri" || host == "tauri.localhost" || host == "localhost";
    if ours {
        return format!("{scheme}://{}", rest.split(['?', '#']).next().unwrap_or(""));
    }
    if KEPT_HOSTS.iter().any(|kept| host == *kept || host.ends_with(&format!(".{kept}"))) {
        format!("{scheme}://{host}/…")
    } else {
        "[link]".to_string()
    }
}

fn own_file(text: &str) -> bool {
    text.starts_with("src/") && [".rs", ".ts", ".tsx"].iter().any(|ext| text.split(':').next().unwrap_or(text).ends_with(ext))
}

fn clean(message: &str, home: Option<&str>) -> String {
    static QUOTED_BY_RUST: OnceLock<Regex> = OnceLock::new();
    static SECRET: OnceLock<Regex> = OnceLock::new();
    static URL: OnceLock<Regex> = OnceLock::new();
    static EMAIL: OnceLock<Regex> = OnceLock::new();
    static PROFILE: OnceLock<Regex> = OnceLock::new();
    static DOUBLE: OnceLock<Regex> = OnceLock::new();
    static SINGLE: OnceLock<Regex> = OnceLock::new();
    static MENTION: OnceLock<Regex> = OnceLock::new();
    static NAME: OnceLock<Regex> = OnceLock::new();

    let text = message.replace("\r\n", "\n");
    let text = match home {
        Some(home) => text.replace(home, "~"),
        None => text,
    };
    let text = pattern(&QUOTED_BY_RUST, r"(?s)(it is inside|out of bounds of) .*").replace_all(&text, "${1} …");
    let text = pattern(&PROFILE, r"(?i)(?:/Users/|/home/|[A-Z]:\\Users\\)[^/\\\s]+").replace_all(&text, "~");
    let text = pattern(&URL, r"[A-Za-z][A-Za-z0-9+.-]*://[^\s\x22'<>`)\]]+").replace_all(&text, |c: &regex::Captures| link(&c[0]));
    let text = pattern(&SECRET, r"(?:\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|(?i:bearer|token)\s+[A-Za-z0-9._~+/=-]{20,}|(?i:basic)\s+[A-Za-z0-9+/]{8,}={0,2}|(?i:x-access-token):[^\s@/]+)").replace_all(&text, "[hidden]");
    let text = pattern(&EMAIL, r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}").replace_all(&text, "[email]");
    let text = pattern(&DOUBLE, r"[\x22“`][^\x22”`\n]*[\x22”`]").replace_all(&text, "\"…\"");
    let text = pattern(&SINGLE, r"(^|[\s(\[:=,])'[^'\n]*'($|[\s).,;:\]])").replace_all(&text, "${1}'…'${2}");
    let text = pattern(&MENTION, r"(^|[^\w@])@[A-Za-z0-9][A-Za-z0-9_-]*").replace_all(&text, "${1}@…");
    let text = pattern(&NAME, r"(^|[\s(\[,;=])([A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+)").replace_all(&text, |c: &regex::Captures| {
        if own_file(&c[2]) { c[0].to_string() } else { format!("{}…/…", &c[1]) }
    });
    text.replace('\n', " ⏎ ").chars().take(LONGEST).collect()
}

fn stamp(seconds: u64) -> String {
    let (days, rest) = (i64::try_from(seconds / 86_400).unwrap_or(i64::MAX), seconds % 86_400);
    let (year, month, day) = civil(days);
    format!("{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}Z", rest / 3600, rest / 60 % 60, rest % 60)
}

fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = u32::try_from(doy - (153 * mp + 2) / 5 + 1).unwrap_or(1);
    let month = u32::try_from(if mp < 10 { mp + 3 } else { mp - 9 }).unwrap_or(1);
    (yoe + era * 400 + i64::from(month <= 2), month, day)
}

pub fn show_logs(app: &AppHandle) {
    use tauri_plugin_opener::OpenerExt;
    if let Ok(dir) = app.path().app_log_dir() {
        let _ = fs::create_dir_all(&dir);
        let _ = app.opener().open_path(dir.to_string_lossy(), None::<&str>);
    }
}

fn report_url(version: &str, os: &str) -> String {
    let app = match os {
        "macos" => "Desktop app on Mac",
        "windows" => "Desktop app on Windows",
        _ => "Desktop app on Linux",
    };
    let encode = |text: &str| text.replace(' ', "+");
    format!("{ISSUES}?template=bug_report.yml&app={}&version={}", encode(app), encode(version))
}

pub fn report(app: &AppHandle) {
    use tauri_plugin_opener::OpenerExt;
    write("report", "Report a Problem opened");
    show_logs(app);
    let url = report_url(&app.package_info().version.to_string(), std::env::consts::OS);
    let _ = app.opener().open_url(url, None::<&str>);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamps_in_utc() {
        assert_eq!(stamp(0), "1970-01-01 00:00:00Z");
        assert_eq!(stamp(1_700_000_000), "2023-11-14 22:13:20Z");
        assert_eq!(stamp(951_782_400), "2000-02-29 00:00:00Z");
    }

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fd-errors-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_same_error_is_counted_not_repeated() {
        let dir = folder("count");
        let mut book = Book::open(dir.join(ERRORS), "1.0.0".into());
        let seen = |message| Seen { kind: "error", window: "review-12", message, stack: "at a.js:3" };
        book.add(&seen("row 7 of acme/secret failed"), vec!["one".into()], "t1");
        book.add(&seen("something else"), vec![], "t2");
        let mut book = Book::open(dir.join(ERRORS), "1.1.0".into());
        book.add(&Seen { window: "review-3", ..seen("row 9 of acme/secret failed") }, vec!["two".into()], "t3");
        assert_eq!(book.problems.len(), 2);
        let first = &book.problems[0];
        assert_eq!((first.count, first.first_at.as_str(), first.last_at.as_str(), first.window.as_str()), (2, "t1", "t3", "review"));
        assert_eq!((first.message.as_str(), first.versions.join(" "), first.steps.join(" ")), ("row 9 of …/… failed", "1.0.0 1.1.0".into(), "two".into()));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn keeps_a_bounded_number_and_survives_a_broken_file() {
        let dir = folder("bound");
        fs::write(dir.join(ERRORS), "{half").unwrap();
        let mut book = Book::open(dir.join(ERRORS), "1.0.0".into());
        for n in 0..MOST_ERRORS + 5 {
            let message = "x".repeat(n + 1);
            book.add(&Seen { kind: "error", window: "panel", message: &message, stack: "" }, vec![], "t");
        }
        assert_eq!(book.problems.len(), MOST_ERRORS);
        assert_eq!(Book::open(dir.join(ERRORS), String::new()).problems, book.problems);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_full_log_makes_way_while_running() {
        let dir = folder("rotate");
        let log = dir.join(FILE);
        fs::write(&log, "short").unwrap();
        rotate(&log);
        assert!(log.exists());
        fs::write(&log, "x".repeat(usize::try_from(LARGEST).unwrap() + 1)).unwrap();
        rotate(&log);
        assert!(!log.exists() && dir.join(OLD).exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_run_that_never_quit_is_told_with_its_last_steps() {
        let dir = folder("stopped");
        let (marker, log) = (dir.join(RUNNING), dir.join(FILE));
        let mut book = Book::open(dir.join(ERRORS), "1.0.0".into());
        died_before(&marker, &log, &mut book);
        assert!(book.problems.is_empty(), "a first run has nothing before it");
        fs::write(&log, (0..50).map(|n| format!("line {n}")).collect::<Vec<_>>().join("\n")).unwrap();
        died_before(&marker, &log, &mut book);
        assert_eq!(book.problems[0].kind, "stopped");
        assert_eq!(book.problems[0].steps.len(), MOST_STEPS + 1);
        assert_eq!(book.problems[0].steps[MOST_STEPS - 1], "line 49");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn keeps_tokens_and_the_home_folder_out() {
        let token = format!("gho_{}", "a".repeat(36));
        let pat = format!("github_pat_{}", "B1_".repeat(10));
        let said = clean(&format!("auth {token} then {pat} and Bearer {}", "x".repeat(24)), Some("/Users/ana"));
        assert_eq!(said, "auth [hidden] then [hidden] and [hidden]");
        for prefix in ["ghp", "gho", "ghu", "ghs", "ghr"] {
            assert_eq!(clean(&format!("token={prefix}_{}", "Q9".repeat(18)), None), "token=[hidden]", "{prefix}");
        }
        assert_eq!(clean(&format!("github_pat_{} failed", "Ab_9".repeat(20)), None), "[hidden] failed");
        assert_eq!(clean("Authorization: Basic eC1hY2Nlc3MtdG9rZW46c2VjcmV0 sent", None), "Authorization: [hidden] sent");
        assert_eq!(clean("authorization: basic dXNlcjpwYXNzd29yZA== sent", None), "authorization: [hidden] sent");
        assert_eq!(clean("pushing to https://x-access-token:s3cr3t-value@github.com/acme/web.git", None), "pushing to https://github.com/…");
        assert_eq!(clean("set X-Access-Token:abc123 for git", None), "set [hidden] for git");
        assert_eq!(clean("basic auth failed", None), "basic auth failed");
        assert_eq!(clean("read /Users/ana/Library/x.json", Some("/Users/ana")), "read ~/Library/x.json");
        assert_eq!(clean("one\r\ntwo\nthree", None), "one ⏎ two ⏎ three");
        assert_eq!(clean(&"y".repeat(LONGEST + 10), None).chars().count(), LONGEST);
    }

    #[test]
    fn keeps_anything_about_people_and_their_work_out() {
        assert_eq!(clean("open /home/bruno/code and C:\\Users\\Carla\\AppData and /Users/dana/x", None), "open ~/code and ~\\AppData and ~/x");
        assert_eq!(
            clean("GET https://api.github.com/repos/acme/secret/pulls/7?x=1 failed, see https://wiki.acme.dev/page", None),
            "GET https://api.github.com/… failed, see [link]"
        );
        assert_eq!(clean("at tauri://localhost/assets/panel-x1.js:3:9", None), "at tauri://localhost/assets/panel-x1.js:3:9");
        assert_eq!(clean("at http://tauri.localhost/assets/a.js?v=2", None), "at http://tauri.localhost/assets/a.js");
        assert_eq!(clean("Could not resolve to a Repository with the name 'acme/secret'.", None), "Could not resolve to a Repository with the name '…'.");
        assert_eq!(clean(r#"title "Fix the payroll bug" by @ana_lima, mail ana@acme.dev"#, None), "title \"…\" by @…, mail [email]");
        assert_eq!(clean("refreshing acme/secret-repo#12 failed", None), "refreshing …/…#12 failed");
        assert_eq!(clean("it couldn't, and it didn't", None), "it couldn't, and it didn't");
        assert_eq!(clean("in a/src/acme-payroll/layoffs.ts", None), "in …/…");
        assert_eq!(clean("byte index 4 is not a char boundary; it is inside 'é' (bytes 3..5) of `let a\nsecret`", None), "byte index 4 is not a char boundary; it is inside …");
        assert_eq!(clean("at src/watch.rs:12 and src/panel.tsx:3", None), "at src/watch.rs:12 and src/panel.tsx:3");
    }

    #[test]
    fn a_report_names_the_app_and_its_version() {
        assert_eq!(
            report_url("1.0.1", "windows"),
            "https://github.com/hyanmandian/focus-diff/issues/new?template=bug_report.yml&app=Desktop+app+on+Windows&version=1.0.1"
        );
        assert!(report_url("1.0.1", "macos").contains("app=Desktop+app+on+Mac"));
        assert!(report_url("1.0.1", "linux").contains("app=Desktop+app+on+Linux"));
    }
}
