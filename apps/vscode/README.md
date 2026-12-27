# MarkFlowy Markdown Editor

Write directly in the Markdown preview. MarkFlowy embeds the Capricorn editor in VS Code, so you can revise a README, check off tasks, and switch back to the Markdown source without leaving the file. The desktop app is optional.

## Get started

If you installed `halodong.markflowy-vscode`, save your work and disable or uninstall that extension first. Both extensions register the same commands and editor. Your existing `markflowy.*` settings still apply.

1. In VS Code 1.150 or later, open Extensions, search for `@id:rhysdong.markflowy`, and select **Install**. If you already have a VSIX, choose **… → [Install from VSIX…](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix)** and select your MarkFlowy `.vsix` file.
2. Open a local `.md` or `.markdown` file in a trusted workspace. MarkFlowy opens by default unless a user or workspace association takes precedence. If the file opens as source, click the pencil in the editor title bar.
3. Edit a heading in the preview. Click the code button to see the change in VS Code’s text editor, then click the pencil to return. To keep both views open, press `Cmd+K V` on macOS or `Ctrl+K V` on Windows and Linux from the source editor.

## Use the extension

| Action | Where to find it |
| --- | --- |
| Open in MarkFlowy Desktop | Editor title bar, tab context menu, Explorer, or Command Palette. Press `Cmd+Shift+Option+M` on macOS or `Ctrl+Shift+Alt+M` on Windows and Linux. |
| Preview and Edit in MarkFlowy | From source, click the pencil or press `Cmd+Shift+V` on macOS or `Ctrl+Shift+V` on Windows and Linux. You can also use the Explorer context menu. |
| Preview and Edit in MarkFlowy to the Side | From source, press `Cmd+K V` on macOS or `Ctrl+K V` on Windows and Linux. Both panes share the same document. |
| Edit Source in VS Code | Click the code button on a MarkFlowy tab to reopen the file in VS Code’s built-in text editor. |
| Toggle Table of Contents | Click the tree icon in the MarkFlowy editor title bar or run the command from the Command Palette. Select a heading to jump to it. |
| Switch in either direction | Press `Ctrl+Cmd+E` on macOS or `Ctrl+Alt+E` on Windows and Linux. Rebind `markflowy.toggleEditor` in Keyboard Shortcuts. |
| Configure MarkFlowy File Associations… | Open the Command Palette, the editor title overflow menu, or the context menu for a file or folder. |

You can type directly in the preview. Both preview commands open the same Capricorn editor that MarkFlowy uses when you open a file. Source editing uses VS Code's standard text editor and Markdown features. Switching in the same tab keeps unsaved changes and undo history. Diffs continue to use your configured diff editor.

Click a link to follow it. To edit its text or destination, hover over it and choose **Edit link**. Web and email links open through VS Code. Relative paths start from the current file's folder. Links such as `#installation` and `./guide.md#installation` jump to the heading in MarkFlowy.

Editing text preserves the original Markdown outside your change, including task checkbox case, list numbering, heading suffixes, table padding and line endings. A notice appears when the visual editor cannot represent part of the source exactly. For example, a table row might have more cells than the header. You can still edit other parts of the document. Use the code button to inspect or edit the original Markdown.

If an edit could overwrite preserved source text, MarkFlowy reverts that edit and keeps the attempted change in a draft. You can continue editing elsewhere. Concurrent edits from another view can still pause synchronization to prevent data loss. Choose **Recover Draft in VS Code** before closing the visual editor. Each draft opens in a separate, unsaved Markdown tab. It contains the visual editor's version, so review it alongside the original before copying any changes.

## Customize the visual editor

Open **Settings** and search for `markflowy.editor`. Changes apply to open MarkFlowy tabs. You can set defaults for your profile, workspace, or workspace folder.

| Setting | Default | What it controls |
| --- | --- | --- |
| `markflowy.editor.showToolbar` | `true` | Show the formatting toolbar above the document. The selection and table menus remain available independently. |
| `markflowy.editor.toolbarItems` | All buttons | Choose and reorder buttons. An empty array hides the toolbar. |
| `markflowy.editor.showOutline` | `false` | Open the table of contents by default. The title bar button toggles it for one tab, even when the toolbar is hidden. |
| `markflowy.editor.outlineDepth` | `6` | Include headings through this level. Set it to `2` for H1 and H2 only. |
| `markflowy.editor.language` | `"auto"` | Follow VS Code, or choose `en`, `zh-CN`, `ja`, `fr-FR`, `es`, `pt-BR`, `ru`, `vi`, `ar-EG`, or `tr`. Unsupported display languages fall back to English. VS Code menus and commands keep the workbench language. |

For a short toolbar and a two-level outline, add these entries to `settings.json`.

```json
{
  "markflowy.editor.toolbarItems": ["h1", "h2", "bold", "italic", "code", "taskList"],
  "markflowy.editor.showOutline": true,
  "markflowy.editor.outlineDepth": 2
}
```

The outline follows heading edits and moves above the document in narrow panes. Opening it leaves the Markdown unchanged.

## Choose default editors

MarkFlowy registers its default editor without writing to your settings. If another extension also claims Markdown by default, choose your preferred editor when VS Code prompts you.

By default, the editor dropdown hides VS Code's built-in **Markdown Preview** and **Markdown Editor** so you can switch between MarkFlowy and **Text Editor**. VS Code applies `workbench.editor.hiddenEditorTypes` to all file types that offer those editors. An explicit user or workspace value takes precedence. Set it to `[]` to show all choices again. The active editor always stays visible, and **Reopen Editor With…** remains available for an explicit choice.

To use the built-in editor by default, run **Configure MarkFlowy File Associations…**, select your user profile or the current workspace, then choose **All Markdown files → Use Text Editor → Apply**. You can also target one file, a filename, a directory, an extension, or a custom glob. Undo a change from the confirmation message or remove the rule later to inherit the default.

Rules use VS Code's `workbench.editorAssociations`. For example, to open documentation in MarkFlowy and generated files in the source editor, merge the following entries into the workspace settings.

```json
{
  "workbench.editorAssociations": {
    "**/docs/**/*.md": "markflowy.editor",
    "**/docs/**/*.markdown": "markflowy.editor",
    "**/docs/generated/**/*.md": "default",
    "**/docs/generated/**/*.markdown": "default"
  }
}
```

Directory globs using `**` can match several folders with the same name, including across workspace roots. Exact-file patterns include the absolute path, so consider using personal settings for those. Temporary switches leave the rules intact.

## Desktop integration

**Open in MarkFlowy Desktop** requires a local installation with CLI protocol 1. The command asks before saving unsaved work. For an untitled document, save it to an eligible local file first. Check any conflict reported by the desktop app before saving again.

- `markflowy.desktop.extensions` defaults to `["md", "markdown"]`. Add `"txt"` to enable external opening of text files. Set `[]` to disable the desktop shortcut. This list is independent of the visual editor.
- `markflowy.desktop.executablePath` is a machine setting. Leave it empty for automatic discovery, or choose a trusted absolute executable path outside your workspace. On macOS you can choose `/Applications/MarkFlowy.app`. On Windows use `markflowy.exe`.

## Current limitations

The visual editor supports local `.md` and `.markdown` files in trusted desktop workspaces. Local and remote images are not loaded. External links are limited to `https:`, `http:` and `mailto:`.

[Report an issue](https://github.com/drl990114/MarkFlowy/issues) · [MarkFlowy website](https://www.markflowy.cc)

<!-- maintainer-notes -->

## Run locally

Use Node.js 24, the repository's Yarn install and VS Code 1.150 or later. From the repository root, install the pinned private runtime if missing. This requires access to the project's GitHub package.

```sh
yarn install:capricorn-runtime
```

Prepare the development extension and open an Extension Development Host.

```sh
yarn workspace markflowy bundle:dev
code --extensionDevelopmentPath="$PWD/apps/vscode" --new-window
```

## Checks

```sh
yarn workspace markflowy typecheck
yarn workspace markflowy test
```

## Prepare a release draft

Push the changes you want to test to MarkFlowy's `main` branch. Updating the pinned Capricorn version or archive SHA-256 in `scripts/install-capricorn-runtime.mjs` on `main` requests a patch draft automatically. Changes to the installer alone leave the version unchanged.

For a manual draft, sign in to GitHub CLI with workflow access to `drl990114/MarkFlowy`. Use the repository root shortcut or the equivalent `mfdev release-vscode` subcommand. Both target remote `main` and leave your local files, commits and tags untouched.

```sh
yarn release:vscode --dry-run
yarn release:vscode
```

The default increment is `--patch`. Choose `--minor` or `--major` for a larger increment. CI uses the highest stable version among the extension manifest, `mf-vscode-v*` tags and existing drafts. It writes the new version only to the staged VSIX. A second request for the same commit skips a completed draft or resumes a missing upload.

The [workflow](https://github.com/drl990114/MarkFlowy/actions/workflows/vscode-release.yml) uses the repository's Capricorn package credentials, checks the extension, and tests the installed VSIX in an isolated VS Code profile. The package goes directly into a GitHub Release draft. Before publishing manually, review distribution of the private runtime and leave **Set as the latest release** unchecked so the desktop updater keeps its download URL.

To reproduce the packaging and installation checks locally with the pinned runtime, run the following commands. On headless Linux, prefix the second command with `xvfb-run -a`.

```sh
yarn workspace markflowy package:vsix
yarn workspace markflowy test:vsix
```

## Publish to VS Code Marketplace

Review the VSIX from a successful draft run, including distribution of the embedded Capricorn runtime. Run [Publish VS Code extension to Marketplace](https://github.com/drl990114/MarkFlowy/actions/workflows/vscode-marketplace.yml) manually on `main`. Enter the version without a prefix and the 64 lowercase hex digits from `shasum -a 256 path/to/package.vsix`.

The workflow checks the draft, CI result, SHA-256, extension ID and version before publishing the same package as `rhysdong.markflowy`. Only the upload step uses the repository's `VSCE_PAT` secret. GitHub Releases remain drafts.
