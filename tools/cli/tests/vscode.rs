use std::process::Command;

fn release() -> Command {
    let mut cli = Command::new(env!("CARGO_BIN_EXE_mfdev"));
    cli.arg("release-vscode");
    cli
}

#[test]
fn dry_run_is_offline_and_only_targets_the_extension_workflow() {
    for bump in ["", "--patch", "--minor", "--major"] {
        let mut cli = release();
        if !bump.is_empty() {
            cli.arg(bump);
        }
        let result = cli.arg("--dry-run").env("PATH", "").output().unwrap();
        assert!(result.status.success());
        let stdout = String::from_utf8(result.stdout).unwrap();
        let field = bump.strip_prefix("--").unwrap_or("patch");
        assert_eq!(
            stdout.lines().last().unwrap(),
            format!("gh workflow run vscode-release.yml --repo drl990114/MarkFlowy --ref main --raw-field bump={field}")
        );
    }
    for args in [
        ["--minor", "--major"],
        ["--patch", "--minor"],
        ["--ref", "dev"],
    ] {
        assert!(!release()
            .args(args)
            .arg("--dry-run")
            .output()
            .unwrap()
            .status
            .success());
    }
}

#[cfg(unix)]
#[test]
fn dispatch_propagates_github_cli_failure() {
    use std::{fs, os::unix::fs::PermissionsExt};
    let dir = tempfile::tempdir().unwrap();
    let gh = dir.path().join("gh");
    fs::write(&gh, "#!/bin/sh\nprintf '%s' \"$*\" > args\nexit 1\n").unwrap();
    fs::set_permissions(gh, fs::Permissions::from_mode(0o755)).unwrap();
    let result = release()
        .current_dir(dir.path())
        .env("PATH", dir.path())
        .arg("--minor")
        .output()
        .unwrap();
    assert!(!result.status.success());
    assert_eq!(
        fs::read_to_string(dir.path().join("args")).unwrap(),
        "workflow run vscode-release.yml --repo drl990114/MarkFlowy --ref main --raw-field bump=minor"
    );
}
