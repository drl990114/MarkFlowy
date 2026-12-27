# Native desktop E2E

These tests drive the real React application in Tauri's WKWebView, with real Rust
commands, files, watchers and SQLite history. Test CI runs them as a required step
on macOS after building the workspaces and the isolated native test binary.

The driver is [WebdriverIO's Tauri embedded provider](https://webdriver.io/docs/desktop-testing/tauri/),
pinned to service/plugin 1.4.0. The optional Cargo `e2e` feature enables its local
WebDriver server. Normal development and release builds do not include that server.
The JavaScript mocking plugin is not used.

## Running

Requires Node 24, macOS 14+, Rust/Tauri prerequisites, and the verified private
Capricorn runtime (`yarn install:capricorn-runtime`). Missing prerequisites fail
the run; there is no skipped-test or editor fallback path.
Both the runner and the native binary reject older or unknown macOS versions,
where WebKit would otherwise fall back to the default data store.

```sh
# Check the suite and runner without compiling or launching the app:
yarn workspace @markflowy/desktop test:e2e:types
yarn workspace @markflowy/desktop test:e2e:runner

# Explicit preparation (CI performs these; test:e2e never builds implicitly):
yarn build
yarn workspace @markflowy/desktop tauri:build:e2e

# All scenarios, serially:
yarn workspace @markflowy/desktop test:e2e
# Or a named scenario:
yarn workspace @markflowy/desktop test:e2e atomic-replace
```

`MARKFLOWY_E2E_BINARY` optionally specifies a prebuilt test binary. The default is
the Cargo workspace's `target/debug/markflowy`. An ordinary production binary
cannot satisfy the native test marker/server checks.

## Coverage

| Scenario | Required outcome |
| --- | --- |
| `cli-version` | With the app running, `version`, `--version` and `-V` print its version and leave a same-named file closed |
| `save-reopen` | UI typing → Cmd+S → exact disk bytes → close → reopen |
| `switch-modes` | Edited content is saved before switching to source, preview and WYSIWYG; each view and the disk retain the exact bytes |
| `external-write` | A real in-place write reloads WYSIWYG and a source document saved after a shorter select-all paste |
| `hidden-directory-write` | An explicitly opened file in nested hidden directories stays in sync after an external write and an atomic replacement |
| `atomic-replace` | Rename replacement reloads and subsequent writes remain watched |
| `dirty-conflict` | The draft and disk version survive until Update is clicked, then the visible WYSIWYG or source body and the disk both contain the external version |
| `switch-tabs` | Rapid A/B switching preserves content ownership and save targets |
| `long-document` | Tab switches preserve the reading position. Saving, closing and reopening the file restores the same passage and highlights its outline entry. Outline jumps work in WYSIWYG and preview |
| `ai-section` | Renaming the first of two identical headings blocks sending until the user reselects it. Only that section reaches the provider |
| `history-restore` | UI restoration creates a dirty draft; disk changes only after save |
| `draft-restart` | SQLite draft persists before process exit and recovers in a new process |
| `theme-sync` | Changing theme mode in either window updates the other open document without reloading it |
| `zoom-sync` | The scaling slider in either window adjusts the actual viewport in both open windows |
| `localization` | Turkish and Arabic settings and toolbar text update while mixed paragraphs retain their own direction |
| `open-containing-folder` | Attaching the active file’s folder preserves the draft, tab identity and save target |
| `undo-baseline` | Undo to the saved version clears the unsaved indicator and the stored draft, then allows closing without saving |
| `undo-conflict` | Undo to an outdated version retains the draft until the user resolves the disk conflict |

The CLI opens fixtures and reads receipts/hashes. Edits, save shortcuts, mode
changes, tab switching and history restoration use WebDriver UI interactions.
Watcher assertions use passive `file status`, never `file wait` (which actively
refreshes the document). The restart scenario uses two separate native launches
with the same isolated profile, and checks that the process ID changed.

## Isolation and diagnostics

Each scenario has a runner-owned temporary root, UUID app identifier and WKWebView
data-store identifier. Configuration, CLI receipts and history live under that
root; Tauri plugin profiles use the unique identifier. The native E2E binary
refuses to start without the matching ownership marker. Automatic update checks
and CLI installation are disabled in this test environment. Default settings
are English, light theme, 1200 × 800 and autosave off.

`ai-section` starts a keyless Ollama stub on an ephemeral loopback port and
configures only that scenario's profile. Its `state/chat.jsonl` contains the
actual chat request bodies for the synthetic fixture.

Scenarios use fresh processes with no retries. Pending (`skip`), exclusive (`only`)
and zero-test runs fail the gate. Each phase requires both a successful process
exit and exactly one completed passing test record. Before cleanup the runner saves
fixture files, SQLite/WAL, CLI receipts and profile state to `reports/`, alongside
screenshots, page source, unhandled frontend errors and native/runner logs.
Cleanup only targets the runner's marked root and exact UUID profile paths;
it never changes HOME or uses the normal MarkFlowy profile. CI uploads reports
even on failure and retains them for seven days. Reports contain fixture text
and must not be populated using private documents.

This first suite covers macOS WKWebView with WebDriver-generated input. It does
not establish system IME, native file-picker, visual-regression, Windows/Linux,
performance or packaged-release acceptance. Local type/unit/lint checks likewise
do not prove that the native suite passed; that result must come from Test CI.
