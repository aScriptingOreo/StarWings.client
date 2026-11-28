//! Whether the game's telemetry switch (an environment variable) is set.
pub const SUPPORTED: bool = cfg!(any(windows, target_os = "linux"));
#[cfg(any(windows, target_os = "linux"))]
pub const VARIABLE: &str = "GRPC_CLIENT_SERVER_ENABLED";
pub const GUIDE: &str =
    "https://github.com/Sokren/sc-telemetry-deck#enabling-telemetry-in-star-citizen";

#[cfg(windows)]
pub fn configured() -> bool {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let Some(root) = std::env::var_os("SystemRoot") else {
        return false;
    };
    let reg = PathBuf::from(root).join("System32").join("reg.exe");
    let query = |key: &str| {
        let output = Command::new(&reg)
            .args(["query", key, "/v", VARIABLE])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        output
            .status
            .success()
            .then(|| registry_setting(&String::from_utf8_lossy(&output.stdout)))
    };
    query(r"HKCU\Environment")
        .or_else(|| query(r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment"))
        .unwrap_or(false)
}

#[cfg(windows)]
fn registry_setting(output: &str) -> bool {
    output.lines().any(|line| {
        let mut columns = line.trim_start().splitn(3, "    ");
        columns
            .next()
            .is_some_and(|name| name.eq_ignore_ascii_case(VARIABLE))
            && matches!(columns.next(), Some("REG_SZ" | "REG_EXPAND_SZ"))
            && columns.next() == Some("true")
    })
}

#[cfg(target_os = "linux")]
pub fn configured() -> bool {
    std::env::var(VARIABLE).as_deref() == Ok("true")
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn configured() -> bool {
    true
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn registry_query_requires_the_saved_true_value() {
        assert!(registry_setting(
            "\r\nHKEY_CURRENT_USER\\Environment\r\n    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    true\r\n"
        ));
        assert!(!registry_setting(
            "    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    false\r\n"
        ));
        assert!(!registry_setting(
            "    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    true extra\r\n"
        ));
        assert!(!registry_setting(
            "    ANOTHER_VARIABLE    REG_SZ    true\r\n"
        ));
        assert!(!registry_setting(""));
    }
}
