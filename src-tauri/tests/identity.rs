//! Who the app says it is, read from the same build-time context the real app
//! uses, under Tauri's mock runtime.

use tauri::test::MockRuntime;

#[test]
fn the_built_context_reports_the_cargo_version() {
    let context = elepe_lib::context::<MockRuntime>();

    assert_eq!(
        context.package_info().version.to_string(),
        env!("CARGO_PKG_VERSION")
    );
}
