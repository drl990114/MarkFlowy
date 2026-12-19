use anyhow::{ensure, Context, Result};
use clap::Args;
use std::process::Command;

/// Request a VSIX release draft from MarkFlowy's remote main branch.
#[derive(Args)]
pub struct ReleaseVscode {
    /// Increment the patch version (default).
    #[arg(long, group = "bump")]
    patch: bool,
    /// Increment the minor version.
    #[arg(long, group = "bump")]
    minor: bool,
    /// Increment the major version.
    #[arg(long, group = "bump")]
    major: bool,
    /// Print the GitHub CLI command without contacting GitHub.
    #[arg(long)]
    dry_run: bool,
}

impl ReleaseVscode {
    pub fn dispatch(&self) -> Result<()> {
        let bump = if self.major {
            "major"
        } else if self.minor {
            "minor"
        } else {
            "patch"
        };
        let field = format!("bump={bump}");
        let args = [
            "workflow",
            "run",
            "vscode-release.yml",
            "--repo",
            "drl990114/MarkFlowy",
            "--ref",
            "main",
            "--raw-field",
            &field,
        ];

        println!("VSIX release draft from remote main. Local changes are excluded.");
        if self.dry_run {
            println!("gh {}", args.join(" "));
            return Ok(());
        }

        let status = Command::new("gh")
            .args(args)
            .status()
            .context("Cannot start GitHub CLI (gh)")?;
        ensure!(status.success(), "VSIX workflow dispatch failed ({status})");
        println!("Track the run at https://github.com/drl990114/MarkFlowy/actions/workflows/vscode-release.yml");
        Ok(())
    }
}
