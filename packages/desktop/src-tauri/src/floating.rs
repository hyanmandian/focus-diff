use std::ffi::c_void;
use std::panic::AssertUnwindSafe;
use std::sync::Mutex;

use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{define_class, msg_send, sel, ClassType, MainThreadOnly};
use objc2_app_kit::{NSPanel, NSResponder, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
use objc2_foundation::{NSObject, NSString};

use crate::sync::Locked;

define_class!(
    #[unsafe(super(NSPanel, NSWindow, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "FocusDiffFloatingPanel"]
    struct Floating;

    impl Floating {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key_window(&self) -> bool {
            true
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main_window(&self) -> bool {
            false
        }

        #[unsafe(method(removeObserver:forKeyPath:))]
        fn remove_observer(&self, observer: &AnyObject, key: &NSString) {
            // SAFETY: what was asked of this window, of the class it inherits from.
            self.as_either_class(|| unsafe { msg_send![super(self), removeObserver: observer, forKeyPath: key] });
        }

        #[unsafe(method(removeObserver:forKeyPath:context:))]
        fn remove_observer_with(&self, observer: &AnyObject, key: &NSString, context: *mut c_void) {
            // SAFETY: as above.
            self.as_either_class(|| unsafe { msg_send![super(self), removeObserver: observer, forKeyPath: key, context: context] });
        }
    }
);

#[derive(Clone, Copy)]
struct Before {
    class: &'static AnyClass,
    observed: &'static AnyClass,
}

static BEFORE: Mutex<Option<Before>> = Mutex::new(None);

impl Floating {
    // macOS keeps an observer with the class its window had when it came. WebKit's come before `make`
    // and others may come after: asked for with the wrong class, one throws, and the app dies.
    fn as_either_class(&self, remove: impl Fn()) {
        let attempt = || crate::diagnostics::expecting(|| objc2::exception::catch(AssertUnwindSafe(&remove)));
        if attempt().is_ok() {
            return;
        }
        let object: &AnyObject = self;
        let now = object.class();
        let before = *BEFORE.held();
        let Some(before) = before else { return };
        // SAFETY: a class this window had, for as long as it takes to ask.
        unsafe { set_class(object, before.observed) };
        let removed = attempt();
        // SAFETY: the class it has.
        unsafe { set_class(object, now) };
        if removed.is_err() {
            crate::diagnostics::write("panel", "an observer that wasn't there was removed");
        }
    }
}

// objc2's own set_class insists on equal sizes, which tao's extra state rules out.
unsafe fn set_class(object: &AnyObject, class: &AnyClass) {
    // SAFETY: the caller's.
    unsafe { objc2::ffi::object_setClass(std::ptr::from_ref(object).cast_mut(), class) };
}

unsafe extern "C-unwind" fn dealloc(window: &AnyObject, dealloc: Sel) {
    let before = *BEFORE.held();
    let Some(before) = before else { return };
    let Some(free) = before.class.instance_method(dealloc) else { return };
    // SAFETY: the class it was made with, so tao's own dealloc frees its state.
    unsafe {
        set_class(window, before.class);
        let free: unsafe extern "C-unwind" fn(&AnyObject, Sel) = std::mem::transmute(free.implementation());
        free(window, dealloc);
    }
}

pub unsafe fn make(window: &NSWindow) {
    let object: &AnyObject = window;
    // SAFETY: every object answers `class`, with the one it was made with even while it's observed.
    let class: &'static AnyClass = unsafe { msg_send![window, class] };
    if class == Floating::class() {
        return;
    }
    if NSPanel::class().instance_size() != NSWindow::class().instance_size()
        || Floating::class().instance_size() != NSWindow::class().instance_size()
        || class.instance_size() < NSWindow::class().instance_size()
    {
        return;
    }
    *BEFORE.held() = Some(Before { class, observed: object.class() });
    // SAFETY: `dealloc` has the signature it's added with, and the class's size was checked above.
    unsafe {
        let dealloc = std::mem::transmute::<unsafe extern "C-unwind" fn(&AnyObject, Sel), Imp>(dealloc);
        objc2::ffi::class_addMethod(std::ptr::from_ref(Floating::class()).cast_mut(), sel!(dealloc), dealloc, c"v@:".as_ptr());
        set_class(object, Floating::class());
    }
    window.setStyleMask(window.styleMask() | NSWindowStyleMask::NonactivatingPanel);
    // SAFETY: it's an NSPanel now.
    let panel = unsafe { &*std::ptr::from_ref::<NSWindow>(window).cast::<NSPanel>() };
    panel.setFloatingPanel(true);
    panel.setHidesOnDeactivate(false);
    window.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::FullScreenAuxiliary);
}

pub fn show(window: &NSWindow) {
    window.makeKeyAndOrderFront(None);
}
