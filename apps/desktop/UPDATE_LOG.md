# UPDATE LOG

## v1.6.0

### Writing with AI

- **Review a rewrite before applying it.** Select a passage and choose **Rewrite with AI** to polish, shorten, expand, or translate it. You can also write your own instructions. MarkFlowy sends only the selected Markdown from your document. Compare the two versions, then replace the selection or insert the result below it.

- **Ask about one section.** Attach a Markdown file in chat and click its name to choose a heading. Pin the section for follow-up questions. If MarkFlowy can no longer identify it, your message stays in the input box until you choose again.

- **Bring an answer into your document.** Choose **Use answer** to insert it at the cursor, append it to the document, open it as a new Markdown draft, or quote it in a follow-up.

- **Decide when Copilot suggests text.** Pause automatic suggestions for the current window from the status bar. In WYSIWYG mode, place the cursor at the end of a paragraph and choose **Suggest now** to request a completion.

### AI Connections

- Under **Settings → AI → OpenAI**, save multiple named connections to OpenAI-compatible services. Fetch models or enter a model ID manually. **Test model** sends a short message and may incur a charge.

- MarkFlowy uses a key from your system credential store to encrypt saved API keys and custom header values on this device. If prompted, unlock the credential store and save again. **Changing a connection’s address clears its previous credentials.**

- Past conversations stay readable when a model is unavailable. If you choose a model at a different service address, MarkFlowy asks you to confirm the switch.

- File attachments no longer include absolute local paths in the metadata sent to the model.

### Editing and Navigation

- **Wrap selected text as you type.** In WYSIWYG mode, select a word and type `(` to surround it with parentheses, or type `*` twice to make it bold. Opening brackets such as `(`, `[`, and `{` also close automatically at the end of a paragraph.

- When editing a formula block, Mermaid diagram, or HTML block, the source and preview sit side by side in wide panes and stack in narrow ones. If an edit temporarily breaks the preview, you can still see the last successful result.

- On an empty list item, press `Enter` or `Backspace` to move up one level at a time. At the outermost level, press again to return to a paragraph.

- Open a single file’s containing folder from the status bar to browse nearby files in the sidebar. Your current tab and unsaved edits stay in place.

- Switching tabs or reopening a long document restores the passage you were reading, even if the cursor was elsewhere. The table of contents also follows jumps between sections more reliably.

- Changing the zoom in one window now updates the other windows too.

- Undoing back to the saved version clears the unsaved indicator after MarkFlowy verifies the file on disk. If the file changed externally, your draft stays available.

- When you cancel text composition with an input method, pending edits are still saved to your draft, even if you stop typing.

- A missing local image no longer interrupts document loading. Restore the image and retry it without reopening the file.

### Export and Languages

- **Choose the body text size for PDFs.** In **Print / Export PDF**, choose 10, 11, 12, or 14 pt, or select **Match editor**. The new default is 11 pt.

- PDF, HTML, and image exports omit the vertical guides beside nested lists while keeping bullets, numbers, and task checkboxes.

- Exports preserve paragraph direction in multilingual documents. Arabic letters now join more reliably in JPG images.

- **Turkish is now available** in MarkFlowy Desktop and the VS Code extension. Quick Open, the command palette, and Settings search now handle Turkish names more reliably.

---

### AI 写作

- **先看改动，再决定是否采用。** 选中文字，点击 **AI 改写**，可以润色、精简、扩写、翻译，也可以自己写修改要求。MarkFlowy 只会把文档中选中的 Markdown 发给模型。对比两个版本后，选择**替换选区**或**插入到下方**。

- **只引用一个章节来提问。** 在聊天中添加 Markdown 文件，点击文件名即可按标题选择章节。后续还要围绕这一节提问，可以将它**固定到当前会话**。如果章节已无法准确定位，MarkFlowy 会保留输入框里的问题，提示你重新选择。

- **把 AI 回答写进文档。** 点击**使用回答**，可以把内容插入到光标处、追加到文末，或用它新建一份 Markdown 草稿。也可以引用这段回答继续追问。

- **按需使用 Copilot 补全。** 在状态栏里可以暂停当前窗口的自动补全。在所见即所得模式下，把光标放到段尾，选择**立即补全**即可手动获取建议。

### AI 连接

- 在**设置 → AI → OpenAI** 中，可以为多个兼容 OpenAI 接口的服务分别命名并保存配置。点击**获取模型**或手动输入模型 ID 即可添加模型。**测试模型**会发送一条短消息，可能产生费用。

- MarkFlowy 使用系统凭据库中的密钥，在本机加密保存 API Key 和自定义请求头的值。如果收到提示，请解锁系统凭据库并重新保存配置。**更改并保存服务地址后，原来的密钥和请求头会被清除。**

- 模型暂时不可用时，仍可阅读历史对话。切换到其他服务地址的模型前，MarkFlowy 会先请你确认。

- 发送文件附件时，MarkFlowy 不再把文件在本机的绝对路径作为附件信息发给模型。

### 编辑与导航

- **给选中的文字加上成对符号。** 在所见即所得模式下，选中一个词，输入 `(` 就能给它加上括号，连按两次 `*` 即可加粗。在段尾输入 `(`、`[` 或 `{` 时，编辑器也会自动补上右括号。

- 编辑块级公式、Mermaid 图表或 HTML 块时，源码和预览在宽栏中左右并排，在窄栏中上下排列。源码暂时不完整、无法渲染时，仍能看到上一次成功的预览。

- 在空列表项上按 `Enter` 或 `Backspace`，每次只减少一级缩进。退到最外层后再按一次，即可回到普通段落。

- 单独打开文件后，点击状态栏的**在侧栏打开文件所在文件夹**，就能浏览同一目录下的其他文件。当前标签页和未保存的修改都会保留。

- 切回标签页或重新打开长文档时，即使光标停在别处，也能回到上次读到的段落。通过目录跳转时，当前章节的高亮也更准确。

- 在一个窗口调整缩放比例，其他窗口也会同步更新。

- 撤销到上次保存的版本后，MarkFlowy 会核对磁盘文件，确认一致后清除未保存标记。如果文件已被其他程序修改，草稿会继续保留。

- 使用输入法时，即使取消选词后没有继续打字，之前尚未写入草稿的修改也会自动保存到草稿中。

- 缺少本地图片时，文档仍能正常打开。补回图片后可以直接重试，无需重新打开文档。

### 导出与语言

- **自选 PDF 正文字号。** 在**打印 / 导出 PDF** 中，可以选择 10、11、12 或 14 pt，也可以选择**跟随编辑器**。默认字号调整为 11 pt。

- 导出 PDF、HTML 和图片时，嵌套列表旁的竖线会隐藏，项目符号、编号和任务复选框都会保留。

- 导出多语言文档时会保留各段落的文字方向。修复了导出 JPG 时部分阿拉伯字母断开的问题。

- **新增土耳其语界面。** MarkFlowy 桌面版和 VS Code 插件均可选择土耳其语。快速打开、命令面板和设置搜索也能更准确地匹配土耳其语名称。

## v1.5.2

### Improvements and Fixes

- In WYSIWYG mode, undoing an edit now returns the cursor to where you were typing. This fixes a jump to the top of the document that could send your next keystrokes into the YAML front matter.

- After you press `Enter` to start a new list item, pasting text now preserves its bullet, number, or task checkbox.

- Fixed a case where following a link to a heading or HTML anchor left the target section folded. In WYSIWYG and Preview modes, the editor now expands the target section and any folded parent sections.

---

### 改进与修复

- 在所见即所得模式下撤销时，页面不再突然跳回文首。光标会回到刚才编辑的位置，继续输入时不会误改 YAML 属性。

- 在列表中按 `Enter` 新建一项后粘贴文字，项目符号、编号或任务复选框都会保留。

- 修复了跳转到标题或 HTML 锚点后仍看不到正文的问题。在所见即所得和预览模式下，编辑器会自动展开目标章节和已折叠的上级章节。

## v1.5.1

### Features

- **Edit image titles in WYSIWYG mode.** Add a title when inserting an image, or click an existing image and choose **Edit description** to change or clear its title. Text such as `&copy;` stays exactly as typed when you reopen the document.

- **Set an exact image width.** Choose **Resize image** to enter a width in pixels, or select **Fit to width** to fill the available space. The height adjusts automatically to keep the image’s proportions.

- **Clear formatting in one step.** Select text and choose **Clear formatting** on the toolbar to remove bold, italic, strikethrough, and highlighting. Links, headings, and lists stay intact.

- **Link to a section with an HTML anchor.** Place `<a id="intro"></a>` before a heading and link to it with `[Introduction](#intro)`. The link still works if you rename the heading. In WYSIWYG and Preview modes, following the link automatically expands the section if it’s folded.

- **Use MarkFlowy in VS Code.** [Install the extension from Marketplace](https://marketplace.visualstudio.com/items?itemName=rhysdong.markflowy) to edit Markdown directly in the preview. Switch to source in the same tab or open the file in MarkFlowy Desktop to keep writing.

### Improvements and Fixes

- Drag any corner of an image vertically or diagonally to resize it without changing its proportions. You can undo each resize separately.

- The `/` menu now puts common commands first, including headings, task lists, quotes, code blocks, and tables.

- Fixed cases where link controls covered the text formatting toolbar while you were selecting text.

- Improved responsiveness when selecting text, typing, and pressing `Enter` in long documents, especially those with large code blocks.

---

### 新功能

- **在所见即所得模式下编辑图片标题。** 插入图片时可以填写标题，也可以点击已有图片，选择**编辑说明**来修改或清空标题。重新打开文档后，标题中的 `&copy;` 等文本仍会原样显示。

- **精确设置图片宽度。** 选择**调整图片尺寸**，可以按像素指定宽度，也可以点击**适应栏宽**让图片铺满当前栏。高度会按比例自动调整。

- **一键清除文字格式。** 选中文字后，点击工具栏上的**清除格式**，即可移除粗体、斜体、删除线和高亮，保留链接、标题和列表结构。

- **用 HTML 锚点链接到指定章节。** 在标题前加上 `<a id="intro"></a>`，再用 `[简介](#intro)` 跳转到该章节。即使修改标题，链接依然有效。在所见即所得和预览模式下，跳转时会自动展开已折叠的目标章节。

- **在 VS Code 中使用 MarkFlowy。** [从 Marketplace 安装插件](https://marketplace.visualstudio.com/items?itemName=rhysdong.markflowy)后，即可直接在 Markdown 预览中编辑。你可以在同一标签页切换到源码，也可以在 MarkFlowy 桌面版中打开当前文件继续写。

### 改进与修复

- 从图片的任意一角上下拖动或斜向拖动，都能按比例缩放图片。每次调整都可以单独撤销。

- 输入 `/` 后，菜单会优先显示标题、任务列表、引用、代码块和表格等常用命令。

- 修复选中文字时，链接操作面板有时会遮挡文字格式工具栏的问题。

- 在长文档中选中文字、输入和按 `Enter` 换行时，编辑器响应更快，尤其是文档中包含大段代码时。

## v1.5.0

### Features

- **Focus on the current paragraph.** In WYSIWYG mode, choose **View → Focus Mode** to dim the surrounding paragraphs as you write.

- **Fold sections with the keyboard.** Press `Ctrl+Shift+[` to fold the current section and `Ctrl+Shift+]` to expand it. Add `Alt` (`Option` on macOS) to apply the shortcut to all sections.

- **Organize AI chats by document.** Keep multiple conversations per file or start a general chat. In **Chat History**, search by chat title or file name, rename a chat, or move it to another document.

- **Choose your AI chat shortcut.** By default, `Enter` now sends your message and `Shift+Enter` starts a new line. You can restore the previous `Shift+Enter` shortcut under **Settings → AI → Chat → Send Message Shortcut**.

- **Quote a passage in AI chat.** Select text in the editor and click **Quote to AI** to add it to your draft without sending it.

- **Adjust reasoning effort.** Choose from the levels supported by the selected AI model. When the model shares its reasoning, you can expand or collapse it in the reply.

- **Find a file or copy its path.** Open the document title menu or **File Information** to show the file in its folder or copy its full path. Right-click a workspace file’s tab to copy its relative path.

- **Use MarkFlowy in Arabic.** Arabic is now available for the desktop app and editor.

### Improvements and Fixes

- MarkFlowy imports your existing AI chat once per workspace. If you later return to an older version, messages you add there stay separate from your new chat history.

- MarkFlowy asks before deleting a chat or discarding a draft and its attachments. When a workspace reaches 50 chats, you’ll be prompted to remove a chat of your choice before starting another.

- In WYSIWYG mode, you can now remove bold from text pasted from a web page without switching to Source Code mode. The editor also filters unsafe inline HTML when you copy or drag content.

- Fixed cases where the close-tab shortcut stopped working or the editor lost keyboard focus after a tab closed.

- In the workspace search box, press `↓` to focus the first result without opening it. Press `Space` to preview a match or `Enter` to keep its tab open.

- In narrow windows, returning to Settings search results now preserves your query and restores keyboard focus to the selected result.

- On Windows, fixed problems opening files from File Explorer and an “Access denied” error when exporting to DOCX with Pandoc.

- Fixed PDF bookmarks that repeated the heading text at a page break.

---

### 新功能

- **专注于当前段落。** 在所见即所得模式下，选择**视图 → 专注模式**，即可突出光标所在段落，淡化其他段落。

- **用快捷键折叠章节。** 按 `Ctrl+Shift+[` 折叠当前章节，按 `Ctrl+Shift+]` 展开。配合 `Alt` 键（macOS 上为 `Option`），即可折叠或展开全部章节。

- **按文档管理 AI 对话。** 可以为同一文件新建多个会话，也可以发起通用对话。在**历史会话**中，按会话标题或文件名搜索，找到后可以重命名或移到其他文档下。

- **自定义 AI 消息发送快捷键。** 现在默认按 `Enter` 发送，按 `Shift+Enter` 换行。如果习惯用 `Shift+Enter` 发送，可在**设置 → AI → 对话 → 发送消息快捷键**中切换。

- **在 AI 对话中引用原文。** 在编辑器中选中文字，点击**引用到 AI**，即可将选段添加到草稿中，消息不会自动发送。

- **调整 AI 推理强度。** 可选的推理强度取决于当前模型。如果模型返回了思考过程，可以在回复中展开或收起。

- **查看文件位置和复制路径。** 从文档标题菜单或**文件信息**中，可以打开文件所在位置或复制完整路径。右键点击工作区内文件的标签页，还可以复制相对路径。

- **新增阿拉伯语界面。** 桌面应用和编辑器均支持阿拉伯语。

### 改进与修复

- 每个工作区的原有 AI 对话只会导入一次。导入后如果回退到旧版，在旧版中新增的消息不会同步到新版，也不会覆盖新版的会话记录。

- 删除 AI 会话或放弃草稿和附件前会先提示确认。工作区内的会话达到 50 个后，新建对话时会提示你手动清理历史会话，不会自动删除旧会话。

- 从网页粘贴文字后，可以直接在所见即所得模式下取消加粗，无需切换到源码模式。复制或拖动内容时也会过滤不安全的行内 HTML。

- 修复部分情况下关闭标签页的快捷键失效，或关闭标签页后编辑器失去键盘焦点的问题。

- 在工作区搜索框中按 `↓` 即可将焦点移到第一条结果，文件不会自动打开。选中匹配项后，按 `Space` 预览，按 `Enter` 打开并保留标签页。

- 在窄窗口中返回设置搜索结果时，会保留搜索词，并将键盘焦点恢复到之前选中的结果。

- 修复 Windows 上从文件资源管理器打开文件失败，以及使用 Pandoc 导出 DOCX 时提示“拒绝访问”的问题。

- 修复导出 PDF 时，分页处的标题文字在书签中重复显示的问题。

## v1.4.2

### Features

- **Edit Markdown reference links in WYSIWYG mode.** Edit a reference link inline, or click a definition’s label, address, or title to edit it. Links that share a definition reflect changes to its address and title.

- **Toggle a task with a shortcut.** With the cursor in a task, press `Cmd+Enter` on macOS or `Ctrl+Enter` on Windows and Linux to check or uncheck it. This also works for nested tasks.

### Improvements and Fixes

- Spellcheck changes now apply to the open document in WYSIWYG and Source Code modes. WYSIWYG underlines misspelled English words when spellcheck is on.

- Improved support for narrow Windows Snap layouts with a smaller minimum window width and a more compact title bar.

- Fixed Markdown indentation when saving a list inside a blockquote nested in another list item.

- Closing a document tab now releases its editor resources and prevents pending updates from closed wide tables.

---

### 新功能

- **在所见即所得模式下编辑 Markdown 引用式链接。** 可以直接编辑链接，也可以点击引用定义中的标签、地址或标题分别修改。共用同一定义的链接会随地址和标题同步更新。

- **用快捷键勾选任务。** 光标位于任务项时，macOS 上按 `Cmd+Enter`，Windows 和 Linux 上按 `Ctrl+Enter`，即可勾选或取消勾选当前任务。嵌套任务也支持此操作。

### 改进与修复

- 所见即所得模式和源码模式的拼写检查开关现在会即时作用于已打开的文档。开启后，所见即所得模式会给拼错的英文单词加下划线。

- 改善 Windows 窗口贴靠在窄区域时的布局，降低窗口最小宽度，并让标题栏在窄窗口下更紧凑。

- 修复保存嵌套引用时的缩进问题。列表项里的引用块包含列表时，保存后仍保留原有层级。

- 关闭文档标签页后会释放编辑器占用的资源，也会停止已关闭文档中宽表格的待处理更新。

## v1.4.1

Features:

- **Use native file dialogs on Linux.** Open files, choose folders, and save through the desktop's XDG FileChooser portal when available. On KDE Plasma, this brings up KDE's own file picker. Install `zenity` to use fallback dialogs on systems without a compatible portal.

- **Customize shortcuts for inserting table rows.** In **Settings → Keyboard Shortcuts**, assign shortcuts to **Insert table row above** and **Insert table row below**. The shortcuts work when editing a table in WYSIWYG mode.

Improvements and Fixes:

- On Linux, double-clicking a Markdown file or passing its path to `markflowy` now opens that file when the app starts.

- Table context menus now fit within the visible editor area. Editor toolbar tooltips appear below their buttons, keeping the tab bar clear.

- Sidebars shrink or collapse to make room for the editor in narrow windows. You can still open a collapsed sidebar from its button. Saved sidebar widths return when the window has enough space.

- Fixed Source Code mode failing to reload changes from another app after you replaced text with a shorter paste. Both automatic reloads and choosing **Update** in the conflict prompt now refresh the editor.

- `markflowy version` now prints the version and exits even when the app is already running.

---

新功能：

- **使用 Linux 桌面的原生文件对话框。** 打开文件、选择文件夹和另存为时，优先使用桌面环境的 XDG 文件选择门户。在 KDE Plasma 下可使用 KDE 自带的文件选择器。没有可用门户时，安装 `zenity` 即可使用备用对话框。

- **自定义插入表格行的快捷键。** 在**设置 → 快捷键**中，可以为**在上方插入表格行**和**在下方插入表格行**设置快捷键。快捷键在所见即所得模式下编辑表格时生效。

改进与修复：

- 修复 Linux 上应用关闭时，双击 Markdown 文件或直接将文件路径传给 `markflowy` 会打开空白文档的问题。

- 表格右键菜单会适应编辑器的可见区域。编辑器工具栏的提示移到按钮下方，避免遮挡标签页。

- 窗口较窄时，侧栏会缩窄或收起，给编辑器留出空间。收起的侧栏仍可通过对应按钮打开，窗口空间足够时会恢复已保存的侧栏宽度。

- 修复源码模式下粘贴较短的文本替换原内容后，无法重新加载外部修改的问题。自动重载和在冲突提示中点**更新**都能正确刷新编辑器内容。

- 即使应用已在运行，`markflowy version` 也会输出版本号并退出。

## v1.4.0

Features:

- **Find a heading in the current document.** Choose **Find heading** in the outline, type part of a title, and press Enter to jump to it. Results include parent headings so you can distinguish sections with the same name.

- **Set the width of your Markdown documents.** Under **Settings → Editor → Style → Document width**, choose a fixed width from 480 to 1600 px, **Follow theme**, or **Full width**. New installations start at 760 px, and existing installations keep their previous width setting. Width and theme changes apply across open windows.

- **Highlight INI code blocks.** Set a code block’s language to `ini` to highlight section names, keys, values, and comments in WYSIWYG and Preview modes.

- **Locate a file from its tab.** Right-click a saved document’s tab and choose **Show in Folder** to reveal it in your system file manager.

- **Read release notes before installing an update.** Choose **View release notes** in the update notification to see what changed.

Improvements and Fixes:

- Tabs opened after you choose **Close others** or **Close all** now stay open. MarkFlowy also keeps a document open if you edit it again while its earlier changes are being saved or discarded.

- The editor now detects external changes to documents opened from nested hidden folders, including when another app saves by replacing the original file.

- Fixed the tab bar intercepting input method keys, keyboard shortcuts with modifier keys, and trackpad pinch-to-zoom gestures.

- The outline now tracks the current section more efficiently when scrolling long documents in Source Code mode. Fixed jumps to outdated headings after switching documents.

- Fixed a delayed scroll that could pull the view back to an earlier click. Switching documents also cancels pending updates to the previous document’s selection.

- When replacement text contains the search term, **Replace** now advances to the next original match.

- Retrying a failed **Quick Open** search now reruns it with the words you already entered.

- Added the **Everforest** and **Solarized** community themes to the **Theme Store** and updated heading and code colors in the built-in **Tokyo Night** theme.

---

新功能：

- **按名称查找文档标题。** 在目录面板选择**查找标题**，输入标题中的几个字，按回车即可跳转。结果会显示上级标题，方便区分同名章节。

- **自定义 Markdown 正文宽度。** 在**设置 → 编辑器 → 样式 → 正文宽度**中，可将宽度固定在 480–1600 px 之间，也可选择**跟随主题**或**全宽**。新安装默认使用 760 px，升级时保留原有的宽度设置。调整宽度或切换主题时，所有已打开的窗口都会同步更新。

- **支持 INI 代码块高亮。** 将代码块语言设为 `ini`，即可在所见即所得和预览模式中高亮显示节名、键、值和注释。

- **从标签页定位文件。** 右键单击已保存文档的标签页，选择**打开文件所在位置**，即可在系统文件管理器中找到该文件。

- **安装更新前可查看更新内容。** 收到更新通知时，选择**查看更新内容**即可阅读新版说明。

改进与修复：

- 使用**关闭其他**或**关闭全部**时，操作开始后新打开的标签页会保留。如果在保存或放弃更改的过程中继续编辑，文档也会保持打开，保留最新修改。

- 修复从隐藏目录打开的文档可能收不到外部修改的问题。即使文件位于多层隐藏目录中，或其他编辑器通过替换原文件来保存，MarkFlowy 也能检测到变化。

- 修复标签栏误拦截输入法选词按键、组合快捷键和触控板捏合缩放的问题。

- 优化源码模式下长文档的目录跟随，减少滚动时重复查找当前标题的开销。修复切换文档后点击旧目录项可能跳错位置的问题。

- 修复快速连续点击时，视图可能滚回较早点击位置的问题。切换文档后，编辑器也会取消上一份文档尚未完成的选区更新。

- 查找替换时，即使替换文本包含搜索词，点击**替换**也会跳到下一处原有匹配。

- **快速打开**搜索失败后，点击重试会用已输入的关键词重新搜索。

- 主题商店新增 **Everforest** 和 **Solarized** 两款社区主题，内置 **Tokyo Night** 也调整了标题和代码配色。

## v1.3.1

Features:

- **Keep links and bookmarks in PDFs exported in the app.** Links to headings and footnotes jump to their targets even when heading bookmarks are turned off. External links keep their full addresses, including URL fragments. In-app export also supports heading bookmarks on Linux.

- **Show or hide automatic numbering in the outline.** Choose **Hide automatic numbering** or **Show automatic numbering** from the outline panel menu. MarkFlowy remembers your choice, and numbers written in the document stay visible.

- **Use MarkFlowy in Brazilian Portuguese.** Select **Português (Brasil)** in Settings to change the desktop and editor interface language.

Improvements and Fixes:

- Improved in-app PDF pagination for A4 and Letter in portrait and landscape. Long tables repeat their headers on continuation pages. Mermaid diagrams use a print-friendly light theme by default and respect themes set in the diagram configuration.

- Fixed the built-in PDF reader scrolling back to the top of the destination page when jumping to a footnote or heading on a page that has yet to render.

- Fixed the outline dropping prefixes such as `1.` or `2)` from formatted headings.

- Improved scrolling in long documents when changing direction, and kept wide-table headers aligned with the visible columns while scrolling.

- Undo and redo now include automatic heading renumbering in the same step as the edit that triggered it.

---

新功能：

- **应用内导出的 PDF 保留链接和书签。** 即使关闭标题书签，文内链接仍能跳到对应的标题或脚注。外部链接保留完整地址及其中的锚点。Linux 也可通过应用内导出生成标题书签。

- **在目录中显示或隐藏自动序号。** 在目录面板菜单中选择**隐藏自动序号**或**显示自动序号**。MarkFlowy 会记住你的选择，正文标题中已有的编号仍会显示。

- **新增巴西葡萄牙语。** 在设置中选择 **Português (Brasil)**，即可切换桌面应用和编辑器的界面语言。

改进与修复：

- 改进应用内导出的 PDF 分页，覆盖 A4 和 Letter 的横向与纵向排版。长表格跨页时会重复表头。Mermaid 图表默认使用便于打印的浅色主题，并保留图表中显式设置的主题。

- 修复内置 PDF 阅读器跳转到尚未渲染页面的脚注或标题时，视口回弹到页首的问题。

- 修复目录中带格式的标题丢失 `1.` 或 `2)` 等前缀的问题。

- 改进长文档反向滚动时的稳定性，并让宽表格的固定表头在滚动时保持与可见列对齐。

- 触发标题自动重新编号的编辑操作现在可以和编号变化一起撤销或重做。

## v1.3.0

Features:

- **Export PDFs directly in the app.** PDF export now defaults to **In-app export**, without requiring a separate browser installation. You can still choose **Browser export** and select or check Chrome, Chromium, or Edge from the export dialog. Native heading bookmarks are supported on macOS and Windows; on Linux, use browser export when you need bookmarks.

- **Find workspace files by name and choose their order.** Switch between content and filename search in the Search panel. The file tree now supports ascending and descending name order, keeps folders first, and remembers the choice for each workspace.

- **Preview and customize personal CSS snippets.** Added templates for completed-task strikethrough, heading dividers, compact tables, and quote accents, with a selector reference and live preview before saving. **Open CSS directory** lets you manage `.css` files in an external editor: new files are discovered automatically and start disabled; changes to enabled files apply automatically.

- **Insert code and math blocks more quickly.** WYSIWYG and Source Code toolbars now include an **Insert** menu for code blocks and math blocks. The same actions are available in the command palette and through configurable shortcuts, defaulting to **Cmd/Ctrl + Alt + C** and **Cmd/Ctrl + Alt + M**.

- **Control app zoom from the keyboard.** Use **Cmd/Ctrl + =** to zoom in, **Cmd/Ctrl + -** to zoom out, and **Cmd/Ctrl + 0** to reset to 100%. These actions are also available in the command palette, and the zoom level is remembered.

- **Optional first-line paragraph indentation.** Added **Settings → Editor → Style → First-line indent** to indent body paragraphs by two characters in the editor, preview, and exports. This changes presentation without inserting spaces into Markdown.

- **Share recent files across windows.** Recently opened saved files now stay in sync across editor windows and remain available after restarting the app.

- **More languages and a new theme.** Added Russian and Vietnamese localization and the **Tokyo Night** theme. New installations default to **MarkFlowy Dark**, while existing appearance preferences are retained.

- **Choose when to install updates.** Update notifications let you choose when to download and install, and you can keep editing during the download. Configure automatic update-check frequency in Settings; the title bar and command palette also provide update actions.

Improvements and Fixes:

- Improved session protection before installing an update or restarting, including multi-window tabs, split layouts, and drafts. Failed installation attempts release editing protection so you can continue working and retry.

- Fixed restoration of unnamed drafts into existing tabs after a window reload, and preserved the latest draft when saving an unnamed document or moving it to a new path.

- Improved virtualized editing and Mermaid previews. Small diagrams are enlarged for readability, while wide diagrams retain readable sizing with horizontal scrolling. Diagram layout changes leave the Markdown source unchanged.

- Fixed pasting code into table cells affecting neighboring cells. Improved highlighted-text contrast in light and dark themes and theme colors in the math source editor.

- The outline now displays inline heading formatting, including bold, italic, code, and strikethrough. Heading-numbering controls clearly distinguish adding and removing numbering and explain that they modify document headings in Markdown.

- Improved default shortcuts on non-Latin keyboard layouts. Language changes now synchronize across open windows, and website text refreshes correctly after switching languages.

- Fixed CLI requests without an explicit window target being handled by other editor windows. File opening, saving, and exporting now stay scoped to the selected window.

- Fixed an extra blank trailing page in native macOS PDF exports caused by spacing after the final paragraph.

---

新功能：

- **直接在应用内导出 PDF。** PDF 导出现在默认使用**应用内导出**，无需另外安装浏览器。也可选择**浏览器导出**，直接在导出对话框中选择或检测 Chrome、Chromium、Edge。macOS 和 Windows 的应用内导出支持标题书签；Linux 下需要书签时，请使用浏览器导出。

- **按文件名搜索工作区，并自定义文件排序。** 搜索面板可切换内容搜索与文件名搜索。文件树新增按名称升序、降序排列，文件夹始终靠前，并按工作区记住排序选择。

- **预览和自定义个人 CSS 片段。** 新增已完成任务删除线、标题分隔线、紧凑表格、引用强调四种模板，提供选择器参考和保存前实时预览。通过**打开 CSS 目录**，可使用外部编辑器管理 `.css` 文件：新文件会自动发现，默认停用；已启用文件的修改会自动生效。

- **更快捷地插入代码块和公式块。** 所见即所得与源码工具栏新增**插入**菜单，也可通过命令面板或自定义快捷键执行。默认快捷键分别为 **Cmd/Ctrl + Alt + C** 和 **Cmd/Ctrl + Alt + M**。

- **通过键盘调整应用缩放。** 按 **Cmd/Ctrl + =** 放大、**Cmd/Ctrl + -** 缩小、**Cmd/Ctrl + 0** 恢复到 100%。命令面板也提供对应操作，应用会记住缩放比例。

- **可选的段落首行缩进。** 新增**设置 → 编辑器 → 样式 → 首行缩进**，让正文段落首行缩进两个字符，编辑器、预览与导出同步生效。仅调整显示排版，不向 Markdown 插入空格。

- **跨窗口共享最近打开的文件。** 已保存文件的最近打开记录在各编辑器窗口之间同步，重启应用后仍可继续访问。

- **新增语言和主题。** 增加俄语、越南语本地化，以及 **Tokyo Night** 主题。全新安装默认使用 **MarkFlowy Dark**，已有用户保留原有外观偏好。

- **自主选择更新时机。** 更新通知允许自行选择下载安装时机，下载期间可以继续编辑。设置中可调整自动检查更新的频率，标题栏和命令面板也提供更新入口。

改进与修复：

- 改进安装更新或重启前的会话保护，覆盖多窗口标签页、分栏布局和草稿。安装失败后解除编辑保护，可继续工作并重试。

- 修复窗口重新加载后，未命名草稿可能重复生成标签页或未正确恢复正文的问题；保存未命名文档或迁移文件路径后，保留最新草稿。

- 优化虚拟化编辑与 Mermaid 预览。小图适度放大以提高可读性，宽图保留可读尺寸并支持横向滚动，图表布局调整不改变 Markdown 源码。

- 修复向表格单元格粘贴代码时影响相邻单元格的问题。改进浅色、深色主题下高亮文字的对比度，以及公式源码编辑器的主题配色。

- 目录现在可显示标题中的粗体、斜体、行内代码和删除线。标题编号按钮明确区分添加与移除操作，并提示编号会修改 Markdown 中的正文标题。

- 改进非拉丁键盘布局下的默认快捷键识别。语言设置在已打开的窗口之间同步，网站切换语言后也会正确刷新文字。

- 修复未指定窗口的 CLI 请求被其他编辑器窗口重复处理的问题，打开文件、保存和导出操作仅作用于选定窗口。

- 修复 macOS 应用内导出 PDF 时，末段间距导致多出空白尾页的问题。

## v1.2.3

Features:

- **Browse files with preview tabs.** Single-click a file in the file tree or workspace search results to reuse a preview tab in that editor group. Double-click the file or its tab, choose **Keep Open** from the tab menu, or edit the document to keep it open. Preview tabs are enabled by default and can be turned off under **Settings → Editor → Tabs**.

- **Switch editing modes from the toolbar.** WYSIWYG, Preview, and Source Code toolbars now all provide a direct view-switching menu. Choose a mode for the pane you are using without first activating another pane.

- **Duplicate a table column.** In WYSIWYG mode, choose **Duplicate column** from a table column's menu to insert a copy beside it, including its header, cell content, formatting, and alignment. Undo and redo are supported.

Improvements and Fixes:

- Fixed mode switching when the same document is open in multiple panes. Each pane keeps its own mode and toolbar; find/replace and source insert actions target the corresponding pane. Unsaved content is preserved when creating a split or switching views.

- Fixed some Base64 images failing to display in WYSIWYG and Preview modes, including Markdown images and HTML `<img>` tags.

- Fixed repeated system file-open requests creating extra windows or duplicate tabs. Opening a file that is already open brings its existing window and tab to the front while preserving unsaved edits.

- Fixed session preservation when closing the last editor window exits the app on Windows and Linux. The last window's tabs, split layout, and drafts can be restored on the next launch; windows closed earlier stay closed.

- Added a visible exit button in the upper-right corner of Zen mode, making it easier to leave Zen mode while the status bar is hidden.

- Improved PDF export browser diagnostics. Invalid paths, incompatible browsers, and detection failures now have clearer messages and expandable details. Also fixed detection and launch compatibility for some Linux browser launcher paths.

---

新功能：

- **通过预览标签页浏览文件。** 单击文件树中的文件或工作区搜索结果，可在当前分栏中复用一个预览标签页。双击文件或标签页、从标签菜单选择**保持打开**，或编辑文档，即可将其保留。预览标签页默认开启，可在**设置 → 编辑器 → 标签页**中关闭。

- **从工具栏直接切换编辑模式。** 所见即所得、预览和源码工具栏现在均提供直接的视图切换菜单，无需先激活其他分栏，即可切换当前操作分栏的模式。

- **复制表格列。** 所见即所得模式下，在表格列菜单中选择**复制当前列**，即可在旁边插入副本，保留表头、单元格内容、格式和对齐方式，支持撤销与重做。

改进与修复：

- 修复同一文档在多个分栏中打开时的模式切换问题。各分栏独立保留编辑模式和工具栏，查找替换及源码插入操作作用于对应分栏；创建分屏或切换视图时保留未保存内容。

- 修复部分 Base64 图片在所见即所得和预览模式下无法显示的问题，覆盖 Markdown 图片链接与 HTML `<img>` 标签写法。

- 修复通过系统重复打开同一文件时，可能创建多余窗口或重复标签页的问题。文件已打开时，优先激活已有窗口和标签页，并保留未保存修改。

- 修复 Windows 和 Linux 下关闭最后一个编辑器窗口并退出应用时，会话未被正确保留的问题。下次启动可恢复最后一个窗口的标签页、分栏布局和草稿，此前单独关闭的窗口保持关闭。

- 在 Zen 模式右上角增加可见的退出按钮，隐藏状态栏时也能方便地退出 Zen 模式。

- 改进 PDF 导出的浏览器诊断，针对路径无效、浏览器不兼容和检测失败提供更清楚的提示及可展开的错误详情；同时修复部分 Linux 浏览器启动器路径的检测与启动兼容性问题。

## v1.2.1

Features:

- **Arrange sidebar panels your way.** Move Files, Search, Bookmarks, Outline, and AI between the left and right sidebars, and reorder their icons by dragging them in the bottom status bar. Panel menus and the command palette also provide move and reset actions. The layout is remembered; moving or hiding the AI panel preserves your draft, attachments, and ongoing response.

- **Collapse branches in the outline.** Expand or collapse heading branches in WYSIWYG, Preview, and Source Code modes. With the outline panel open, use **Cmd/Ctrl + Alt + [** to collapse all branches and **Cmd/Ctrl + Alt + ]** to expand them, or choose the actions from the panel menu. This only changes the outline view and leaves document content unchanged.

Improvements and Fixes:

- Restore all open editor windows after quitting the app, including workspaces and standalone documents, with their tabs, split layouts, and drafts. Windows closed individually stay closed. Draft recovery now respects workspace boundaries.

- Improved editor table layout: column widths adapt to visible content and the available editor width. Widths stay stable while typing and adjust when the window or editor layout changes.

- Improved editor scrolling in long documents, reducing position jumps when revisiting content or navigating to search results. Refined **PageUp / PageDown** navigation and focus transitions between body text and code blocks.

- Fixed caret and selection positioning when switching from WYSIWYG to Source Code mode in documents with nested lists or different Markdown indentation, including large documents. Switching modes preserves the original Markdown formatting until you edit it.

- Fixed image links when working with a saved file outside a workspace. With **Save to a path relative to the current file** selected, inserting, dropping, or pasting images now creates links relative to the document's folder, making the document and its images easier to move together.

- Improved Windows update recovery. If an installation was interrupted, the next launch pauses automatic installation and lets you retry, turn off automatic updates, or continue using the app. Also fixed update package and signature matching across platforms.

- Refined text selection in desktop controls to avoid accidentally selecting labels in toolbars, sidebars, and settings while keeping document text, input fields, paths, and error details selectable.

---

新功能：

- **自由安排侧栏面板。** 文件、搜索、书签、大纲和 AI 面板可在左右侧栏之间移动，也可拖动底部状态栏中的图标调整顺序。面板菜单和命令面板同样提供移动与恢复默认布局操作，布局会自动记住；移动或隐藏 AI 面板时，保留输入草稿、附件和正在生成的回复。

- **折叠大纲中的标题层级。** 所见即所得、预览和源码模式下均可展开或收起大纲分支。打开大纲面板后，按 **Cmd/Ctrl + Alt + [** 折叠全部标题，按 **Cmd/Ctrl + Alt + ]** 展开全部标题，也可通过面板菜单操作。折叠仅影响大纲显示，不修改文档内容。

改进与修复：

- 退出应用后再次启动，恢复退出前打开的工作区和单文件窗口，以及各自的标签页、分栏布局和草稿。主动单独关闭的窗口不再重新打开，草稿恢复也会遵循对应的工作区边界。

- 改进编辑器的表格布局，根据可见内容和编辑区域宽度分配列宽。输入时保持列宽稳定，窗口或编辑器布局变化后自动调整。

- 改进编辑器的长文档滚动，减少返回已浏览内容或跳转搜索结果时的位置跳动，并优化 **PageUp / PageDown** 翻页及正文与代码块之间的焦点切换。

- 修复包含嵌套列表或不同 Markdown 缩进的文档从所见即所得切换到源码模式时，光标与选区定位不准确的问题，覆盖长文档场景。未编辑内容前，切换模式保留原有 Markdown 格式。

- 修复未打开工作区、单独编辑已保存文件时的图片链接。选择**保存到相对当前文件的路径**后，插入、拖放或粘贴图片会生成相对于文档所在目录的链接，方便将文档与图片一起移动。

- 改进 Windows 更新中断后的恢复。上次安装未完成时，下次启动会暂停自动安装，可选择重试、关闭自动更新或继续使用应用。同时修复不同平台更新包与签名的匹配问题。

- 优化桌面操作区域的文本选择，减少工具栏、侧栏和设置中的标签被误选，同时保留正文、输入框、路径和错误详情的文本选择能力。

## v1.2.0

Features:

- **Fold document sections.** In WYSIWYG mode, use the control beside a heading to collapse or expand its section. Folded headings remain in the outline, and jumping to a heading, anchor, or search result automatically reveals the containing section. Folding leaves the Markdown content and undo history unchanged.

- **Find and choose themes more easily.** **Settings → Theme Store** now has its own entry. Browse previews of built-in, community, and local themes in separate groups. Choose light and dark themes separately while keeping your current display mode, including following the system. Added the **TheBlue** community theme by **太极**.

- **Optional smooth cursor.** Added **Settings → Editor → Behavior → Smooth cursor** for the body text cursor in WYSIWYG mode. It is off by default, applies to open editors immediately, and follows the system's reduced-motion preference.

Improvements and Fixes:

- Improved outline tracking in WYSIWYG, Preview, and Source Code modes. The active heading follows the caret while editing and the visible section while scrolling to read. Long outlines reveal the active heading without interrupting manual outline browsing.

- Fixed caret and selection restoration when switching between Source Code and WYSIWYG modes, including selections inside code blocks. Mode switching keeps the latest content position and no longer takes focus back from another input while an editor is loading.

- Improved draft recovery during startup and when closing a tab, window, or workspace. Documents waiting for recovery stay protected from editing and saving. If recovery fails, retry it or, when the draft can be retained safely, choose **Keep draft and close** to recover it later.

- Fixed local images inside Markdown HTML blocks, including relative paths in `<img>` tags. Images resolve against the current document's folder, cached previews keep each document's paths separate, and surrounding HTML remains visible while images are being resolved.

---

新功能：

- **按标题折叠章节。** 所见即所得模式下，通过标题旁的按钮收起或展开对应章节。折叠后的标题仍保留在目录中，通过目录、锚点或搜索结果跳转时会自动展开目标所在章节。折叠不修改 Markdown 内容，也不影响撤销记录。

- **更方便地查找和选择主题。** **设置 → 主题商店**现在有了独立入口，按内置、社区和本地主题分组展示，并提供预览。可分别选择浅色与深色主题，同时保留当前显示模式，包括跟随系统。社区主题新增由**太极**制作的 **TheBlue**。

- **可选的丝滑光标。** 新增**设置 → 编辑器 → 行为 → 丝滑光标**，为所见即所得模式的正文光标启用平滑动画。默认关闭，修改后即时应用到已打开的编辑器，并遵循系统的减少动态效果设置。

改进与修复：

- 改进所见即所得、预览和源码模式下的目录跟随。编辑时随光标更新当前标题，滚动阅读时随可见章节更新；目录较长时自动显示当前标题，同时避免打断手动浏览目录。

- 修复源码与所见即所得模式切换时的光标、选区恢复，包括代码块内的选区。切换后保留当前内容位置；编辑器加载期间若已转到其他输入框，不再抢回焦点。

- 改进启动及关闭标签页、窗口或工作区时的草稿恢复。等待恢复的文档会保持编辑和保存保护；恢复失败时可重试，或在草稿能够安全保留时选择**保留草稿并关闭**，稍后再恢复。

- 修复 Markdown 内嵌 HTML 中的本地图片显示，包括 `<img>` 标签中的相对路径。图片按当前文档所在目录解析，缓存预览不会混用不同文档的路径；图片解析期间，周围的 HTML 内容仍可正常显示。

## v1.1.0

Features:

- **Open standalone files in separate windows.** Added **Settings → General → Application → Open single files in a new window**, enabled by default. Files outside the current workspace open in a new window, while workspace files stay in the current window. Turn it off to open other files in the current window too.

- **Export PDFs with heading bookmarks.** Added **Export PDF** with A4 or Letter paper, portrait or landscape orientation, and optional heading bookmarks for navigating the document. Export uses a compatible local Chrome, Chromium, or Edge installation; automatic detection and manual browser selection are available under **Settings → Export → PDF Export**. System printing is also available through **Print…**.

- **Reorder table rows and columns.In WYSIWYG mode, use a table row's menu to **Move row up** or **Move row down**, or a column's menu to **Move column left** or **Move column right**. Row moves keep the header fixed; column moves carry the header and alignment with them. Content, formatting, and selection are preserved, with undo/redo support.

- **Restore automatic image sizing.** After resizing an image in WYSIWYG mode, hover or focus it and choose **Restore automatic size** from its actions. This removes explicit dimensions so the image uses its natural proportions within the available content width. Undo restores the previous size.

Improvements:

- Improved bookmark management with sorting by name or creation time, remembered sorting and grouping preferences, and an **Untagged** group. Existing bookmarks migrate automatically, changes stay in sync across windows, and conflicting edits prompt a reload while preserving your current edits.

- Folder deletion confirmation now shows the target path and counts of contained files and subfolders before moving a folder to the trash or deleting it permanently. Incomplete counts are marked, and permanent deletion has a clearer warning.

- Refined the draft-protection failure indicator into a compact warning icon. Hover or focus it to read the status, or click it to retry draft protection.

- Updated Japanese translations throughout the app and added localized labels for table movement and automatic image sizing.

---

新功能：

- **在独立窗口打开单文件。** 新增**设置 → 通用 → 应用 → 在新窗口打开单文件**，默认开启。工作区外的文件会在新窗口打开，当前工作区内的文件仍在当前窗口打开；关闭后，其他文件也会在当前窗口打开。

- **导出带标题书签的 PDF。** 新增**导出 PDF**，支持 A4 或 Letter 纸张、横向或纵向，以及用于跳转文档标题的可选书签。导出使用本机兼容的 Chrome、Chromium 或 Edge，可在**设置 → 导出 → PDF 导出**中自动检测或手动选择浏览器；也可通过**打印…**使用系统打印。

- **调整表格行列顺序。所见即所得模式下，通过表格行菜单选择**上移一行 / 下移一行**，或通过列菜单选择**左移一列 / 右移一列**。移动数据行时表头保持不变，移动列时表头与对齐方式一同移动；保留内容、格式与选区，支持撤销和重做。

- **恢复图片自动尺寸。** 在所见即所得模式下调整图片大小后，悬停或聚焦图片，从操作按钮中选择**恢复自动尺寸**，即可清除固定宽高，让图片按原始比例适应内容区域宽度。撤销可恢复此前的尺寸。

改进：

- 完善书签管理，新增按名称或创建时间排序，记住排序与分组偏好，并在标签视图中显示**未分类**书签。旧书签自动迁移，多窗口之间同步更新；编辑冲突时保留当前修改，并提示重新加载。

- 将文件夹移到回收站或永久删除前，确认框会显示目标路径及其中的文件、子文件夹数量。统计不完整时明确标注，永久删除的风险提示也更清楚。

- 草稿保护失败提示改为紧凑的警告图标，悬停或聚焦可查看状态，点击即可重试草稿保护。

- 更新应用中的日文翻译，并补齐表格移动与图片自动尺寸操作的多语言文案。

## v1.0.0

After around three years of development and refinement, MarkFlowy has finally reached v1.0.0. Thank you to everyone who has used it, shared feedback, and contributed along the way.

Highlights:

- **Meet Capricorn, the new editor engine.** Capricorn powers WYSIWYG and Preview modes, with loading and rendering optimized for large Markdown documents. Both modes share the same renderer for a more consistent editing and reading experience. Source Code mode remains available through the editor toolbar's **More → View** menu.

- **A quieter space for a single file.** Open a Markdown file and start writing without opening a folder first. With one document open and no workspace folder, the tab bar folds away automatically; click the document name to rename it, or move the pointer to the bottom edge to reveal the status bar. Opening another document or splitting the editor brings the tabs back.

- **A workspace when you need one.** Work with recent files and folders, draggable tabs, split editors, bookmarks, an outline, Quick Open, and workspace search. Use the title-bar workspace menu to open files or folders, revisit recent work, or open a folder in another window.

- **Richer Markdown editing.** Write with tables, task lists, code, math, Mermaid, and block conversion. Select text for the floating formatting toolbar, use the block handle's **Convert to** menu, or right-click a table data row and choose **Duplicate row**. Improved selections and mixed-direction text support make editing more flexible; body text direction can be set globally or per document while source and code stay left to right.

- **Your own Mermaid, math, and code snippets.** Save frequently used diagrams, formulas, and code in **Settings → Snippet Library**, with custom entries, editable copies of built-in examples, and previews. In WYSIWYG mode, type `/` and choose a snippet from the **Mermaid**, **Math**, or **Code** submenu, or reuse one in an existing block through its toolbar's **Insert snippet** button. Snippets are stored locally and available across workspaces.

- **Commands and focus.** Open the command palette with **Cmd/Ctrl + Shift + P**, search files with **Cmd/Ctrl + P**, or enter Zen mode with **Cmd/Ctrl + Shift + F**. Search and customize bindings in Settings.

- **Your appearance, your theme.** Use the visual theme editor to create, inspect, preview, and export declarative JSON themes. Light and dark variants, semantic colors, typography, and personal CSS snippets can be managed from Settings.

- **Code editing that fits your habits.** Under **Settings → Editor**, configure indentation, automatic bracket closing, visible whitespace, and code typography. Source Code and embedded code editors have separate options for line wrapping, line numbers, and active-line highlighting; changes apply to open editors.

- **Local history and recovery.** Open **More → Local history** to review and compare previous versions, and configure retention in Settings. Restore saved drafts after a normal exit or reload, including unnamed documents and unsaved edits, and review conflicts when files change outside the app.

- **Refined desktop controls and everyday fixes.** More compact title, tab, status, and settings areas; a file-tree action to reveal the active file; clearer encoding and line-ending controls; and improved localization. Fixed editor focus restoration after closing Settings, undo handling in split editors, and file-tree ordering after file operations. Error reporting is now opt-in and disabled by default.

---

历经三年多的开发与打磨，MarkFlowy 终于迎来了 v1.0.0。感谢每一位使用、反馈和参与贡献的朋友，陪伴这个项目走到今天。

主要更新：

- **认识全新的 Capricorn 编辑器内核。** Capricorn 驱动所见即所得与预览模式，针对大篇幅 Markdown 优化加载与渲染。两种模式共用同一套渲染，让编辑与阅读的显示效果更一致；源码模式继续保留，可通过编辑器工具栏的**更多 → 视图**切换。

- **更安静的单文件写作。** 直接打开 Markdown 文件即可开始写作，无需先打开文件夹。未打开工作区文件夹且只有一个文档时，标签栏会自动收起；点击文档名称即可重命名，将鼠标移到窗口底边可显示状态栏。打开另一份文档或拆分编辑器后，标签栏自动恢复。

- **需要时，再展开工作区。** 支持最近文件与文件夹、标签页拖拽、分屏、书签、目录、快速打开及工作区搜索。通过标题栏的工作区菜单打开文件或文件夹、返回最近的工作，也可在新窗口打开文件夹。

- **更完整的 Markdown 编辑体验。** 支持表格、任务列表、代码、公式、Mermaid 和块类型转换。选中文字即可使用浮动格式工具栏，通过块操作按钮的**转换为**菜单调整内容类型，也可右键表格数据行选择**复制当前行**。改进选区与混合方向文本支持，正文方向可全局或按文档设置，源码与代码保持从左到右。

- **为 Mermaid、公式和代码块配置常用片段。** 在**设置 → 片段库**中保存常用图表、公式和代码，支持新建自定义片段、复制内置示例后修改，以及预览效果。所见即所得模式下，输入 `/` 后从 **Mermaid、Math 或 Code** 的子菜单选择片段，也可通过已有块工具栏的**插入片段**按钮复用。片段保存在本地，可跨工作区使用。

- **命令与专注写作。** 按 **Cmd/Ctrl + Shift + P** 打开命令面板，按 **Cmd/Ctrl + P** 快速打开文件，按 **Cmd/Ctrl + Shift + F** 开关 Zen 模式，并在设置中搜索和自定义快捷键。

- **自己的外观与主题。** 通过可视化主题编辑器创建、检查、预览和导出声明式 JSON 主题；在设置中管理浅色与深色变体、语义颜色、字体排版和个人 CSS 片段。

- **更贴合习惯的代码编辑。** 在**设置 → 编辑器**中调整缩进、括号自动补全、空白字符显示和代码排版。源码编辑器与内嵌代码编辑器可分别设置自动换行、行号和当前行高亮，修改后即时应用到已打开的编辑器。

- **本地历史与恢复。** 通过**更多 → 本地历史**查看并比较早期版本，在设置中配置保留策略。正常退出或刷新后可恢复已保存的草稿，包括未命名文档与未保存修改；外部文件修改与编辑内容冲突时，会提示确认。

- **更紧凑的桌面交互与日常修复。** 改进标题栏、标签栏、状态栏和设置布局，新增文件树定位当前文件入口，完善编码、换行符控制与多语言文案。修复关闭设置后的编辑器焦点恢复、分屏编辑时的撤销归属，以及文件操作后的文件树排序问题。错误报告改为主动选择开启，默认关闭。

## v0.101.1

Have an issue, a feature request, or an idea? Share it in [MarkFlowy v1: Feedback & Ideas](https://github.com/drl990114/MarkFlowy/issues/1209). All feedback is welcome!

Features:

- Added automatic recovery of unsaved documents after a normal app exit or window reload, including unnamed documents and edits made with autosave disabled. Drafts are restored when reopening their workspace, while conflicting changes on disk are flagged for review.

- Added a searchable **Convert to** menu in the WYSIWYG editor. Click the block handle on the left or press **Cmd/Ctrl + Shift + X** to convert existing content into paragraphs, headings, lists, quotes, code, math, Mermaid, or HTML blocks where supported. The menu supports keyboard navigation, multiple selected blocks, and undo/redo.

- Added staged **Cmd/Ctrl + A** selection: select the current paragraph or block first, then the entire document. Inside a table, selection expands from the current cell's contents to the whole table, then the document. Code blocks and live-preview source editors also support selecting their own content before handing selection back to the document, with localized hints for the next step.

- Added editable HTML ruby annotations using `<ruby>`, `<rt>`, and `<rp>`. Write or paste the markup directly into Markdown to display annotations in WYSIWYG and Preview modes; annotation text and tags remain editable, with source preservation, copy/paste, and undo/redo support.

Improvements and Fixes:

- Improved sidebar resizing and visibility. Drag a divider to resize or collapse either sidebar, then reopen it from the status bar or its shortcut to restore its width and content. Sidebars stay alongside the editor in narrow windows, and collapsed dividers no longer leave an invisible drag target at the window edge.

- Fixed **Settings → Editor → Wysiwyg → Code block wrap** in the Capricorn editor. Changing the setting updates open code blocks immediately while preserving their content, selection, and undo history.

- Improved Markdown input for Setext headings and nested lists. Underlines made of `=` or `-` can be confirmed with Enter to create headings, and their original style is preserved when editing or copying. Typing nested ordered and bullet-list prefixes now creates the correct list structure.

- Added **Cmd/Ctrl + Enter** inside code blocks to move into the following paragraph, creating one when needed. The action preserves code content and supports undo/redo so writing can continue below the block.

---

欢迎大家到 [MarkFlowy v1：意见与想法收集](https://github.com/drl990114/MarkFlowy/issues/1209) 反馈使用中遇到的各种问题、功能需求和改进建议，任何想法都欢迎交流！

特性：

- 新增正常退出应用或刷新窗口后的未保存文档恢复，支持未命名文档，以及关闭自动保存时的编辑内容。重新打开对应工作区时会恢复草稿；若磁盘文件存在冲突修改，会提示处理。

- 所见即所得编辑器新增可搜索的 **转换为** 菜单。点击块左侧的操作按钮，或按 **Cmd/Ctrl + Shift + X**，即可将已有内容转换为正文、标题、列表、引用、代码块、公式、Mermaid 或 HTML 块，不支持的转换会显示原因。支持键盘选择、多块批量转换及撤销、重做。

- 新增分级 **Cmd/Ctrl + A** 全选：首次选中当前段落或块，再次按下选中全文。表格内依次选择当前单元格内容、整张表格和全文；代码块与实时预览的源码编辑区也支持先选内部内容，再扩展至全文，并显示本地化的下一步提示。

- 新增可编辑的 HTML 注音标记，支持 `<ruby>`、`<rt>` 和 `<rp>`。直接在 Markdown 中输入或粘贴这些标记，即可在所见即所得与预览模式下显示注音；注音文字和标签均可编辑，并支持保留源码、复制粘贴及撤销、重做。

改进与修复：

- 改进左右侧栏的缩放与显隐行为。拖动分隔线可调整宽度或收起侧栏，再通过状态栏按钮或快捷键打开时恢复原有宽度与内容。窄窗口下侧栏保持与编辑器并排显示；收起后不再在窗口边缘留下不可见的拖拽区域。

- 修复 Capricorn 编辑器中 **设置 → 编辑器 → 所见即所得 → 代码块换行** 不生效的问题。修改设置后，已打开的代码块会立即更新，并保留内容、选区和撤销记录。

- 改进 Setext 标题与嵌套列表的 Markdown 输入。输入由 `=` 或 `-` 组成的标题下划线后，可按 Enter 确认转换，编辑和复制时保留原有标题写法；连续输入嵌套的有序、无序列表前缀时，会生成正确的列表层级。

- 代码块内新增 **Cmd/Ctrl + Enter**，可跳转到后续段落，必要时自动创建段落，方便继续在代码块下方输入正文。操作保留代码内容，并支持撤销、重做。

## v0.101.0

Features:

- Added **Quick Open** with **Cmd/Ctrl + P**. Search workspace files by filename or relative path with fuzzy matching, open recent files immediately, and use the arrow keys and Enter to navigate and open results.

- Expanded shortcut customization in **Settings → Keyboard Shortcuts** with command search, key recording, conflict detection, and controls to remove a binding or restore its default. Changes apply to application and editor commands without reopening documents; copy and paste keep their native system shortcuts.

- Added **Settings → General → Startup** options for the left and right sidebars. Choose a startup panel or restore the last selected panel and its open/closed state on the next launch.

- Added a floating formatting toolbar for selected text in the WYSIWYG editor, with **bold**, *italic*, strikethrough, and highlight. Formatting supports selections across paragraphs, keyboard access, and undo/redo.

- Added rectangular selection across table cells for copying, clearing, and formatting the selected area. Table headers now stay visible while scrolling through long tables and remain editable and selectable.

- WYSIWYG links now respect the **Settings → Editor → Link editing** option: use a popover or edit the Markdown syntax inline. The link actions also let you switch to Markdown editing for an individual link.

- Added support for single-line and multiline `<iframe>` blocks in HTML previews, allowing HTTP(S) embeds to load in a sandbox while preserving their Markdown source.

Improvements and Fixes:

- Improved workspace restoration: expanded folders and bookmark groups, global search criteria and collapsed result groups, and document scroll positions and text selections are remembered. Restored searches refresh their results while retaining the selected match when it still exists.

- Improved consistency between WYSIWYG and Preview modes by sharing the same editor renderer and preserving document state when switching modes. Refined typography and contextual controls for code blocks, live previews, front matter, and images.

- Added syntax highlighting for `diff` and `patch` code blocks, with distinct backgrounds for added and deleted lines and clearer hunk headers.

- Improved Markdown link and image handling for paths containing spaces, Chinese characters, parentheses, and percent encoding, while preserving reference syntax and surrounding whitespace when saving. In WYSIWYG and Preview modes, links can navigate to headings in the current document or other local files.

- Fixed global search navigation and highlighting in WYSIWYG and Source Code modes, including results in newly opened files and when switching between files. WYSIWYG matches now handle escaped Markdown correctly and remain visible as the document layout settles after opening.

- Fixed **Cmd/Ctrl + F** to open document search in the active editor group, including from code blocks and live previews. Custom shortcuts are respected, and pressing the shortcut again focuses the search field without clearing the query. The find and replace bar now appears directly below the editor tabs.

- Improved search results inside code blocks and Mermaid, HTML, and math live previews by revealing the matching source. Matches in hidden link or image URLs reveal and highlight the containing element or block.

- Improved search responsiveness in large documents by reusing query results and processing searches in cancellable chunks. Rapidly selecting different results cancels outdated navigation so earlier requests do not pull the editor back to a previous match.

- Expanded localized labels and messages across find and replace, Settings, keyboard shortcuts, bookmarks, editor loading, and application updates.

- Improved the contrast of the workspace name in the title bar and simplified global search results with compact rows, aligned filenames and snippets, and clearer emphasis on the current match. Simplified the update dialog's version/date display and release notes layout while retaining full content and update actions.

- Simplified editor controls and keyboard focus feedback. Removed the editor's inline AI text actions and background task status list; the AI assistant remains available in the sidebar.

---

特性：

- 新增 **快速打开**，按 **Cmd/Ctrl + P** 即可按文件名或相对路径模糊搜索工作区文件，也可直接打开最近访问的文件；支持方向键选择、Enter 打开结果。

- 完善 **设置 → 快捷键** 中的自定义能力，支持搜索命令、录制按键、检测冲突、移除绑定和恢复默认。应用及编辑器快捷键修改后无需重新打开文档即可生效，复制与粘贴保留系统原生快捷键。

- 新增 **设置 → 通用 → 启动** 选项，可分别指定左右侧栏的启动面板，或在下次启动时恢复上次选中的面板及其展开、关闭状态。

- 所见即所得编辑器新增文本选区浮动工具栏，可快捷设置**粗体**、*斜体*、删除线和高亮。支持跨段落选区、键盘操作及撤销、重做。

- 表格支持跨单元格矩形选区，可复制、清空和设置选中区域的格式。长表格滚动时，表头会保持可见，并继续支持编辑和选择。

- 所见即所得模式下的链接现已支持 **设置 → 编辑器 → 链接编辑方式** 选项，可选择弹窗编辑或在正文中编辑 Markdown 语法；也可通过链接操作单独切换为 Markdown 编辑。

- HTML 预览新增单行及多行 `<iframe>` 块支持，可在沙箱中加载 HTTP(S) 嵌入内容，并保留原始 Markdown 源码。

改进与修复：

- 改进工作区状态恢复，记住文件树和书签标签的展开状态、全局搜索条件及结果分组的折叠状态，以及文档滚动位置和文本选区。恢复搜索时会重新查询结果，并在原命中仍存在时保留选中位置。

- 所见即所得与预览模式共用同一编辑器渲染，切换模式时保留文档状态，显示效果更一致。优化代码块、实时预览、Front Matter 和图片的排版及上下文操作控件。

- 为 `diff` 和 `patch` 代码块新增语法高亮，通过不同背景区分新增、删除行，并更清晰地标识差异区块头。

- 改进包含空格、中文、括号和百分号编码的链接及图片路径处理，保存时保留引用式语法和周围空白。在所见即所得与预览模式下，链接可跳转到当前文档或其他本地文件的标题。

- 修复所见即所得和源码模式下全局搜索结果的跳转与高亮，覆盖首次打开文件及跨文件切换。所见即所得模式现在能正确处理 Markdown 转义字符，并在文档打开后的布局调整中保持命中内容可见。

- 修复 **Cmd/Ctrl + F** 无法唤起单文档搜索的问题，在正文、代码块和实时预览中均可打开当前编辑器分组的查找栏。支持自定义快捷键，重复按下只重新聚焦输入框并保留关键词；查找替换栏移至编辑器标签栏下方。

- 改进代码块及 Mermaid、HTML、公式实时预览中的搜索定位，命中时展开对应源码；搜索到隐藏的链接或图片地址时，定位并突出显示所属元素或块。

- 优化大文档搜索响应，通过复用查询结果和可取消的分段查询减少重复计算。快速切换搜索结果时会取消旧的定位请求，避免编辑器被拉回上一个命中位置。

- 完善查找替换、设置、快捷键、书签、编辑器加载及应用更新等界面的多语言文案与提示。

- 提高顶部工作区名称的文字对比度；全局搜索结果采用紧凑行布局，对齐文件名与内容摘要，并突出当前命中。简化更新提醒中的版本、日期及日志排版，保留完整内容和更新操作。

- 简化编辑器界面和键盘焦点反馈，移除编辑器内的 AI 文本快捷操作及后台任务状态列表；侧栏 AI 助手继续保留。

## v0.100.1

Features:

- Added **Copy to…** to the File Tree context menu, allowing files to be copied to a chosen folder. **Duplicate file** creates a copy in the same folder, and name conflicts are handled automatically without overwriting existing files. Absolute and relative paths are now grouped under **Copy path**.

Improvements and Fixes:

- Fixed the **Full Width** setting in WYSIWYG mode. The editor now switches between a centered reading column and full width immediately, without reopening the document.

- Restored the **Placeholder** setting in WYSIWYG mode. Empty paragraphs can show localized hints such as “Type '/' for commands,” and the setting takes effect immediately.

- Improved list indentation with Tab / Shift + Tab and Cmd/Ctrl + ] / [. Nested content, task states, and undo/redo are preserved, while bullet markers distinguish nesting levels more clearly.

- Improved automatic Markdown formatting while typing tables, task lists, callouts, inline math, and links. Typing `---` at the start of a document creates Front Matter, while typing it after a paragraph creates a horizontal rule; Backspace can undo the Front Matter conversion.

---

特性：

- 文件树右键菜单新增“复制到…”，可将文件复制到指定文件夹。“创建副本”可在当前文件夹生成副本，遇到重名时会自动调整名称，避免覆盖已有文件；绝对路径和相对路径统一收纳到“复制路径”子菜单。

改进与修复：

- 修复所见即所得模式下“全宽”设置不生效的问题。现在可即时切换居中阅读栏与全宽布局，无需重新打开文档。

- 恢复所见即所得模式的“占位符提示”设置。空段落可显示“输入 / 使用命令”等本地化提示，开关即时生效。

- 改进列表的 Tab / Shift + Tab 和 Cmd/Ctrl + ] / [ 缩进操作，保留嵌套内容、任务勾选状态及撤销重做记录，并通过不同的项目符号更清晰地区分列表层级。

- 改进输入表格、任务列表、提示块、行内公式和链接时的 Markdown 自动格式转换。在文档开头输入 `---` 会创建 Front Matter，在段落后输入则生成分隔线；按 Backspace 可撤销 Front Matter 转换。

## v0.100.0

⚠️Breaking Changes⚠️:

- **This release introduces substantial breaking changes.** The editor core has been rebuilt, and some editing behaviors and interactions may differ from earlier versions.

Highlights:

- **A huge leap in editor performance.** The most exciting result of this rewrite is how quickly large Markdown documents open: **a 2 MB Markdown file opened in around 1 second in testing**, so you can start working on long documents much sooner.

---

⚠️破坏性变更⚠️：

- **这是一次包含较大破坏性变更的版本更新。** 本次对编辑器核心进行了重构，部分编辑行为和交互体验可能与旧版有所不同。

亮点更新：

- **全新编辑器，超高性能。** 这次重构最让人兴奋的变化，就是大文件打开速度的大幅提升：**实测 2 MB 的 Markdown 文件可在 1 秒左右打开**，让长文档写作也能快速开始。

## v0.90.0

Features:

- Added Pandoc export for Markdown documents in DOCX, ODT, and EPUB formats. Open a Markdown document, choose **More → Export with Pandoc** from the editor toolbar, then select a format; Pandoc can be detected automatically or configured under **Settings → Export**.

- Added drag-and-drop tab management. Drag a tab along the tab bar to reorder it, or drop it onto another split editor's tab bar to move the document between editor groups; drop indicators and edge auto-scrolling help with longer tab lists.

- Added external file-change synchronization for open documents. Clean documents reload automatically when changed by another application; if the document also has local edits, use the alert below the editor to **Update** from disk or **Overwrite** the disk version with the current content.

- Added path-copy actions to the File Tree. Right-click a file or folder, then choose **Copy → Copy path** or **Copy relative path** to copy its absolute path or its path relative to the current workspace.

Improvements and Fixes:

- Improved File Tree startup and folder collapsing. The workspace root now opens automatically, and the **Collapse All** button on the right side of the root row reliably closes every subfolder while keeping the workspace root visible.

---

特性：

- Markdown 文档新增 Pandoc 导出，支持 DOCX、ODT 和 EPUB 格式。打开 Markdown 文档后，在编辑器工具栏的“更多”菜单中选择“使用 Pandoc 导出”，再选择目标格式；可自动检测 Pandoc，也可前往“设置 → 导出”配置其可执行文件。

- 新增标签页拖拽管理。拖动顶部标签页可调整同一分组内的顺序，也可将其拖到其他分屏的标签栏，在编辑器分组之间移动文档；较长的标签列表还支持落点提示和边缘自动滚动。

- 新增已打开文档的外部文件变更同步。文档没有本地修改时，会自动载入其他应用写入的最新内容；如果同时存在本地编辑，可在编辑器底部提示条中选择“更新”以载入磁盘版本，或选择“覆盖”以用当前内容替换磁盘版本。

- 文件树新增路径复制操作。右键点击文件或文件夹，在“复制”子菜单中选择“复制路径”或“复制相对路径”，即可复制绝对路径或相对于当前工作区的路径。

改进与修复：

- 改进文件树的初始展开与文件夹收起行为。工作区根节点现在会自动展开；点击根节点右侧的“折叠全部”按钮，可可靠收起所有子文件夹并保持工作区根节点可见。

## v0.89.0

Features:

- Added interactive image preview controls for zooming in or out, viewing at actual size, and fitting images to the editor window.

- Local file links in Markdown now open directly in the current editor group, with relative paths resolved from the current document; web links continue to open in the browser.

- Added a compact workspace switcher in the title bar or status bar, with search for recent workspaces and quick actions to open another folder or clear recent history.

Improvements and Fixes:

- Reworked WYSIWYG lists around the standard nested-list model, improving bullet, ordered, and task list conversion, Markdown round-tripping, Enter and Backspace behavior, and task checkbox alignment.

- Improved File Tree navigation with a workspace root that stays visible while scrolling and clearer file and folder icons.

- Refined startup and appearance restoration so the selected theme and application shell are restored more consistently while a workspace loads, with clearer retry and workspace-change states.

---

特性：

- 图片预览新增交互式缩放控制，支持放大、缩小、按实际尺寸显示以及适应编辑器窗口。

- Markdown 中的本地文件链接现在会直接在当前编辑器分组内打开，相对路径会基于当前文档解析；网页链接仍会在浏览器中打开。

- 标题栏或状态栏新增紧凑的工作区切换器，可搜索最近使用的工作区，并快速打开其他文件夹或清空最近记录。

改进与修复：

- 将所见即所得列表统一迁移到标准嵌套列表模型，改进无序列表、有序列表和任务列表的转换、Markdown 往返序列化、Enter 与 Backspace 行为，以及任务复选框的对齐。

- 改进文件树导航，滚动时保持工作区根节点可见，并提供更清晰的文件与文件夹图标。

- 优化启动与外观恢复逻辑，在工作区加载期间更一致地恢复所选主题和应用框架，并提供更清晰的重试与切换工作区状态。

## v0.88.0

Features:

- Added hierarchical heading numbering in WYSIWYG mode. Open the Table of Contents panel on the right, then click the ordered-list button in the upper-right corner of its header to add or remove Arabic prefixes such as `1、` and `1.1、`; numbered documents keep their heading paths synchronized when headings are inserted or reordered.

- Added Print / Export PDF for Markdown documents. 

- Added a pure-character count mode to the status bar, excluding spaces, line breaks, and other whitespace.

- Added a Windows x64 Portable ZIP that can be extracted and run without installation. It uses the system WebView2 Runtime and keeps MarkFlowy's existing user-level data location.

Improvements and Fixes:

- Improved WYSIWYG block dragging with more reliable block selection, drag previews, and editor-native HTML and plain-text transfer data when moving or copying content.

- Polished the compact Desktop interface across tabs, sidebars, toolbars, the status bar, Settings, and workspace information, with more consistent tooltips, control styling, and keyboard-accessible tabs.

---

特性：

- 所见即所得模式新增层级标题编号。打开右侧“目录”面板，点击面板标题栏右上角的有序列表按钮，即可一键添加或移除 `1、`、`1.1、` 等阿拉伯数字前缀；在已编号文档中插入或重排标题时，层级路径会自动同步。

- Markdown 文档新增“打印 / 导出 PDF”。

- 底部状态栏新增“纯字符”统计模式，不计空格、换行和其他空白字符。

- 新增 Windows x64 Portable ZIP，解压后即可运行，无需安装；该版本使用系统 WebView2 Runtime，并继续使用 MarkFlowy 现有的用户级数据目录。

改进与修复：

- 改进所见即所得模式的块拖拽，提升块选中、拖拽预览以及移动或复制内容时 HTML 和纯文本传输的可靠性。

- 统一标签栏、侧边栏、工具栏、状态栏、设置页及工作区信息的紧凑视觉和交互，并改进 Tooltip、控件样式及标签页的键盘操作。

## v0.87.0

Features:

- Added Zen Mode for distraction-free writing. With a document open, click the focus icon at the far right of the bottom status bar, or press Cmd/Ctrl + Shift + F. Zen Mode hides sidebars, tabs, toolbars, the status bar, and inactive split panes while preserving the current editor and layout state. Press the same shortcut or Escape twice to exit and restore the previous layout.

- Redesigned Settings as a dedicated full-page experience with search, clearer category navigation, a more compact responsive layout, and improved accessibility. Use Back to App or press Escape to return to the editor.

- Enhanced WYSIWYG table editing with header rows and left, center, and right column alignment. New tables now start with a header row, inserted rows retain column alignment, and Markdown alignment is preserved when opening and saving documents. Repeatedly pressing Cmd/Ctrl + A inside a table now selects the current cell, then the table, then the whole document.

Improvements and Fixes:

- Reorganized editor-group actions around the tab bar, making new-tab, split-editor, group, and sidebar controls easier to find and use in multi-pane layouts.

- Improved copy, cut, and paste behavior around embedded code, HTML, Mermaid, and math editors. Cross-block selections now preserve their Markdown structure and block metadata more reliably, while selections contained inside an embedded editor continue to behave locally.

- Fixed Preview images that could render as fallback text, especially remote SVG badges. Image loading now preserves source information, retries the original remote URL when needed, and uses a subtler non-blocking progress indicator.

---

特性：

- 新增 Zen Mode（禅模式），提供更专注的写作空间。打开文档后，可点击底部状态栏最右侧的专注图标，或按下 Cmd/Ctrl + Shift + F 进入；进入后会隐藏侧栏、标签栏、工具栏、状态栏及非活动分屏，同时保留当前编辑器和布局状态。再次使用同一快捷键或连续按两次 Esc，即可退出并恢复此前布局。

- 将设置改版为独立的全页面体验，新增设置搜索和更清晰的分类导航，并优化紧凑布局、响应式显示及无障碍体验。可点击“返回应用”或按下 Esc 回到编辑器。

- 增强所见即所得表格编辑，支持表头行以及左对齐、居中和右对齐。新建表格默认包含表头，插入新行时会继承列对齐方式，打开和保存文档时也会保留 Markdown 表格对齐信息。在表格内连续按 Cmd/Ctrl + A，会依次选中当前单元格、整张表格和整个文档。

改进与修复：

- 重新整理标签栏附近的编辑器分组操作，让新建标签、拆分编辑器、分组操作及侧栏开关在多分屏布局中更易发现和使用。

- 改进代码、HTML、Mermaid 和数学公式等嵌套编辑器周围的复制、剪切与粘贴行为。跨块选区现在能更可靠地保留 Markdown 结构和块元数据，嵌套编辑器内部的局部选区仍保持原有操作方式。

- 修复预览图片可能显示为替代文字的问题，尤其是远程 SVG 徽章图片；现在会保留图片源信息，必要时回退到原始远程地址，并使用更轻量且不遮挡内容的加载进度提示。

## v0.86.0

Features:

- 🌟🌟🌟🌟🌟🌟 The web version is now officially launched, supporting online editing of GitHub repositories and local browser editing. We look forward to your use and feedback! https://www.markflowy.cc

Improvements and Fixes:

- Improved WYSIWYG Markdown handling for inline links and quotes containing only images, enhancing the display and selection reliability of source code markers surrounding inline images, links, autolinks, and other atomic inline content.

- Fixed an issue that incorrectly inserted blank lines between adjacent items in unordered lists, ordered lists, and task lists when serializing Markdown in WYSIWYG mode.

- Improved editor initialization and lifecycle stability, and fixed a module initialization issue that could prevent the editor from rendering.

- Optimize the style and loading logic of image nodes.

---

特性：

- 🌟🌟🌟🌟🌟🌟 Web 端正式上线，支持在线编辑 github repo 以及纯浏览器本地编辑，期待大家的使用与反馈！https://www.markflowy.cc/zh

改进与修复：

- 改进所见即所得模式对仅包含图片的行内链接和引用式链接的 Markdown 处理，提升行内图片、链接、自动链接及其他原子行内内容周围源码标记的显示与选区可靠性。

- 修复所见即所得模式序列化 Markdown 时，在无序列表、有序列表和任务列表的相邻条目之间错误插入空行的问题。

- 提升编辑器初始化与生命周期稳定性，并修复可能导致编辑器无法渲染的模块初始化问题。

- 优化图片节点的样式和加载逻辑

## v0.85.2

Features:

- Expanded Mermaid support with ELK and tidy-tree layouts, Lucide and Logos icon packs, and better rendering for complex directional subgraphs.

- Added a manual collapse control for Live Preview source panels, so the source can be hidden when it is no longer needed, including in the always-split layout.

---

特性：

- 扩展 Mermaid 支持，新增 ELK 与 tidy-tree 布局、Lucide 与 Logos 图标包，并优化复杂方向子图的渲染效果。

- 为实时预览的源码面板新增手动收起操作；不再需要查看源码时可直接隐藏，在始终分栏布局下也可以使用。

## v0.85.0

Features:

- Added a unified image insertion flow to both Source Code and WYSIWYG modes. Images can now be inserted from an HTTP/HTTPS URL or selected from the local computer through the toolbar and slash menu, with local files handled according to the image settings.

- Improved table keyboard navigation: use Mod + Enter to leave the current table and continue writing in a new paragraph below it, while Shift + Enter continues to insert a line break inside the current cell.

Improvements and fixes:

- Redesigned the update dialog with clearer version and release date information, rich Markdown release notes, and support for opening external links.

- Fixed case-only file and folder renames on case-insensitive file systems while preserving conflict detection for existing paths.

- Improved Windows CLI installation and update reliability by repairing outdated wrappers, prioritizing the managed CLI path, cleaning up legacy executables, and avoiding console flashes during process checks.

---

特性：

- 为源码模式和所见即所得模式新增统一的图片插入流程。现在可通过工具栏或斜杠菜单插入 HTTP/HTTPS 网络图片，或从电脑选择本地图片；本地图片会按照图片设置中的规则进行处理。

- 优化表格键盘操作：使用 Mod + Enter 可退出当前表格，并在表格下方的新段落中继续输入；Shift + Enter 仍会在当前单元格内插入换行。

改进与修复：

- 重新设计更新提示弹窗，更清晰地展示版本号、发布日期和 Markdown 格式的更新说明，并支持打开外部链接。

- 修复在大小写不敏感的文件系统上仅修改文件或文件夹名称大小写时被误判为名称冲突的问题，同时保留对真实路径冲突的检测。

- 提升 Windows CLI 的安装和更新可靠性，可修复过期的命令包装器、优先使用 MarkFlowy 管理的 CLI 路径、清理旧版可执行文件，并避免进程检测时出现控制台闪烁。

## v0.84.0

Features:

- Upgraded Preview mode with richer rendering for syntax-highlighted code, HTML, Mermaid diagrams, and inline and block math, including fenced math blocks and theme-aware Mermaid diagrams.

- HTML, Mermaid, and block math live previews now use a preview-first workflow. Source code opens while editing or in fullscreen, collapses after editing, and can optionally remain side by side with the preview.

Improvements and fixes:

- Improved preview image loading with skeleton and progress feedback, lazy asynchronous decoding, and more reliable handling of local, remote, and reference images. Image export now waits for pending preview resources.

- Improved preview security and reliability with safer HTML and Mermaid rendering, isolated block errors, interactive HTML content, better text wrapping, keyboard and focus handling, and accessibility.

---

特性：

- 升级预览模式，增强代码高亮、HTML、Mermaid 图表及行内和块级公式的渲染，并支持围栏式数学公式和跟随主题变化的 Mermaid 图表。

- HTML、Mermaid 和块级公式实时预览采用“预览优先”交互：编辑或进入全屏时显示源代码，编辑结束后自动收起，也可在设置中选择始终并排显示源码和预览。

改进与修复：

- 优化预览图片加载，新增骨架屏和加载进度提示、懒加载及异步解码，并提升本地、远程和引用式图片的处理可靠性；导出图片时会等待预览资源加载完成。

- 提升预览的安全性与稳定性，包括更安全的 HTML 和 Mermaid 渲染、错误块隔离、可交互的 HTML 内容，以及更好的文本换行、键盘焦点和无障碍体验。

## v0.83.0

Features:

- Redesigned Chat AI with a new conversation interface, workspace-based history, conversation export, and controls for editing, regenerating, branching, and deleting messages.

- Chat AI can now use the current document or multiple open files as context, discover available models automatically, and connect to local Ollama models more easily.

- Refreshed Settings, theme controls, dialogs, and common form components for a more consistent and accessible experience.

Improvements and fixes:

- Improved editor and file explorer performance, especially when working with multiple tabs, searches, and larger workspaces.

- Made saving, Save As, workspace switching, and file rename, move, delete, and drag-and-drop operations safer and more reliable, including better handling of concurrent changes and path conflicts.

- Fixed flickering during file rename validation and improved editor layout stability.

---

特性：

- 全新设计 Chat AI 对话界面，支持按工作区保存对话历史、导出对话，以及编辑、重新生成、切换分支和删除消息。

- Chat AI 现在可以将当前文档或多个已打开文件作为上下文，支持自动发现可用模型，并优化了本地 Ollama 模型的连接体验。

- 更新设置页、主题配置、弹窗及常用表单组件，提供更加统一且易用的交互体验。

改进与修复：

- 优化编辑器和文件树性能，在多标签、搜索及大型工作区场景下更加流畅。

- 提升保存、另存为、工作区切换，以及文件重命名、移动、删除和拖拽操作的安全性与可靠性，更好地处理并发修改和路径冲突，降低内容丢失风险。

- 修复文件重命名校验时的闪烁问题，并提升编辑区域布局稳定性。

## v0.82.1

Features:

- Support quick date insertion in the editor via mod + ;

- Added install-linux.sh script for easier downloading.

Fixes:

- Optimized table overflow styles.

- Fixed theme changes following the system settings.

- Fixed image export issues.

---

特性：

- editor 支持快速插入日期，通过 mod + ;

- 新增 install-linux.sh 脚本，更方便下载。

修复：

- 优化表格溢出的样式

- 修复跟随系统的主题变化

- 修复图片导出问题


## v0.82.0

Features:

- Added file exclusion patterns setting, integrated with the file explorer and search.

- Enhanced CLI window management and command execution for more reliable command-line workflows.

- Added split editor layout support.

- Added accent color customization in appearance settings.

- Improved HTML live preview rendering with details support and additional tests.

Fixes:

- Normalized font family values for valid CSS and more reliable theme rendering.

- Improved Windows system theme detection and synchronization for better consistency when following the system theme.

---

特性：

- 新增文件排除规则设置，集成到文件树和搜索。

- 增强 CLI 的窗口管理与命令执行能力，提升命令行工作流可靠性。

- 支持分屏 editor 布局。

- 外观设置新增强调色自定义。

- 改进 HTML 实时预览渲染，支持 details 内容并补充相关测试。

修复：

- 规范字体族配置为合法 CSS 值，提升主题渲染稳定性。

- 优化 Windows 系统主题检测与同步，提升跟随系统主题时的一致性。

## v0.81.5

Features:

- Improved live preview blocks for HTML, Mermaid, and math with a unified editing experience, preview toggle, copy source, and fullscreen preview support.

- Improved block transform and slash menu interactions, including better menu scrolling, outside-click closing, and more reliable selection behavior.

- Improved desktop startup and editor loading with lazy-loaded editor panels and a loading skeleton while file content is being prepared.


- Improved Windows CLI installation with a more reliable command wrapper.

Fixes:

- Fixed focus and visual issues around slash menu and context menu interactions.

---

特性：

- 改进 HTML、Mermaid 和数学公式的实时预览块，统一编辑体验，并支持预览切换、复制源码和全屏预览。

- 改进块转换菜单和斜杠菜单交互，包括菜单滚动、点击外部关闭以及选区保持。

- 优化桌面端启动和编辑器加载，编辑区域按需加载，并在文件内容准备期间显示加载占位。

- 改进 WindowsOS CLI 安装逻辑，命令包装器更加可靠。

修复：

- 修复斜杠菜单和上下文菜单交互中的焦点与视觉问题。


## v0.81.0

Features:

- Add theme support for system theme.  (#1113)

- Enhance CLI path handling and support relative paths. (#1112)

- Add empty paragraph placeholder toggle setting.

- Update font settings and improve theme consistency across the application.

- Enhance search functionality with improved state management and UI updates.

---

特性：

- 明亮主题支持跟随系统(#1113)

- 增强 CLI 路径处理，支持相对路径。(#1112)

- 新增 placeholder 显示/隐藏设置。

- 更新字体设置，改善应用内主题一致性。

- 改进搜索功能的状态管理和 UI 更新。

## v0.80.1

Features:

- Support CLI open command, quickly open files or folders via command line.

- Support typewriter mode for focused writing experience.

- Support shortcut to toggle between source code and WYSIWYG modes.

- Support link open in editor.

- Replaced KaTeX with MathJax for math rendering, with display mode support for inline math.

- Lazy load file tree for better performance.

- Optimized multiple code logic and page presentation.

Fixes:

- Fixed file tree toggle error.

- Fixed NewFileInput issue under Chinese input method.

- Fixed i18n not working in some cases.

- Fixed build errors and improved stability.

- Replaced unwrap() with proper error handling for better safety.

- Fixed aborted streams handling and improved cleanup.

---

特性：

- 支持 CLI open 命令，可通过命令行快速打开文件或文件夹。

- 支持打字机模式，提供更专注的写作体验。

- 支持快捷键在源代码模式和所见即所得模式之间切换。

- 支持编辑器内链接打开。

- 数学公式渲染由 KaTeX 替换为 MathJax，行内数学公式支持显示模式。

- 文件树懒加载，提升性能。

- 优化多处代码逻辑和页面展示。

修复：

- 修复文件树切换错误。

- 修复中文输入法下创建文件的异常问题。

- 修复部分场景下 i18n 不生效的问题。

- 修复构建错误，提升稳定性。

- 使用安全的错误处理替代 unwrap()，提升安全性。

- 修复中断流的处理并优化清理逻辑。

## v0.55.4

I wrote an article on how to use Copilot and Ollama in MarkFlowy. If you encounter some problems, you may find solutions here, [Use Copilot with Ollama](https://www.markflowy.cc/en/docs/Extension/UseCopilotWithOllama)。

Fixes:

- The style is adjusted, and the TOC location is back

- Fix Copilot configuration errors

---

我写了一篇如何在 MarkFlowy 中使用 Copilot 和 Ollama，如果你遇到了一些问题，也许可以在这里找到解决方案, [如何Copilot 与 Ollama 配合使用](https://www.markflowy.cc/zh/docs/Extension/UseCopilotWithOllama)。

修复：

- 样式调整，目录位置回退回去了

- 修复 Copilot 配置错误的问题

## v0.55.3

Fixes:

- Feature convergence: removed Git management functionality.

- After switching between Traditional and Simplified Chinese, the save status is updated to “Unsaved” and supports undo.

- Fixed the issue where the zoom ratio was not initialized.

- Fixed the issue where some toolbar buttons were unresponsive.

---

修复：

- 功能收敛，删除 git 管理功能

- 繁简切换后，保存状态更新为“未保存”，支持撤销

- 缩放比例没有初始化的问题修复

- 工具栏部分按钮点击没反应的问题修复

## v0.55.2

Features:

- 【Beta】 Added Copilot plugin in WYSIWYG mode, supporting document auto-completion. It is disabled by default due to instability and needs to be enabled in settings.

- Adjusted interface layout for simplified display and optimized interaction experience.

- Added Traditional/Simplified Chinese toggle, accessible via “More” in the Editor toolbar.

- New Theme Store allows submitting themes via PR. See [Custom Theme Documentation](https://github.com/drl990114/MarkFlowy/blob/main/docs/en/Extension/CustomTheme.md) for details.

- Support importing local CSS files, which are loaded on application startup.

- Optimized image loading in HTML blocks, now supporting relative paths.

Fixes:

- Fixed the issue on macOS where pasting in code blocks required secondary confirmation.

- Fixed rendering issues on Windows caused by incorrect Mark matching.

- Optimized image loading to support encoded paths.

- Numerous performance improvements.

---

特性：

- 【Beta】所见即所得模式下新增 Copilot 插件，支持文档自动补全，因还不稳定，默认关闭，需在设置中开启。

- 界面布局调整，简化显示，优化交互体验。

- 支持繁简切换，在 Editor 工具栏的 “更多” 中使用。

- 新增主题商店，可以通过 PR 来提交主题，详细操作请看：[Custom Theme Documentation](https://github.com/drl990114/MarkFlowy/blob/main/docs/zh/Extension/CustomTheme.md),

- 支持导入本地 CSS 文件，应用启动时会加载该文件。

- html 块中的图片加载优化，支持相对路径。

修复：

- 修复 MacOS 中代码块粘贴需要二次确认的问题。

- 修复 Windows 下 Mark 匹配错误导致的渲染问题。

- 优化图片加载，支持 encode 后的路径。

- 很多的性能优化。

## v0.51.1

Features:

- Support for opening file location via right-click, using the system's default file explorer.

- Optimized global search display: each matching line is shown separately, with improved performance.

- Added more block types to the '/' slash menu.

- Added `fileName` variable when saving images to paths relative to the document; see settings for details.

- Added multiple built-in themes.

- Added support for spell check settings (disabled by default).

- Support for quickly inserting `front-matter` nodes by typing `---` at the beginning of a document.

- Support for closing Editor tabs using the middle mouse button.

- Add setting native menu for MacOS.

Fixes:

- Rewrote the search plugin with support for syntax highlighting in code blocks.

- Improved code block language editing: using up/down arrow keys to move the cursor will now focus the language selection box first.

- Optimized overall performance and styles.

---

特性：

- 支持右键打开文件所在位置，使用系统默认的文件浏览器打开。

- 全局搜索显示优化，每行匹配字符单独显示，并优化性能。

- '/' 快捷菜单补充更多块类型。

- 保存图片到文件相对路径时，新增 `fileName` 变量，具体可见设置中的描述。

- 新增多个内置主题。

- 支持设置拼写检查，默认关闭。

- 编辑器支持通过在文档开头输入 `---` 快速插入 `front-matter` 节点。

- 支持通过鼠标中键关闭 Editor 标签页。

- 为 MacOS 添加`设置`原生菜单。

修复：

- 搜索插件重写，支持代码块的高亮。

- 代码块的语言编辑体验支持，支持上下方向键移动光标会先聚焦到语言选择框。

- 优化性能与样式。

## v0.50.2

Fixes:

- Paste events temporarily do not support customization due to browser security policy restrictions, affecting user experience. Continuous optimization will be carried out in the future.

- Support for parsing `front-matter` syntax.

---

修复：

- 粘贴事件暂时不支持自定义，因为浏览器安全策略限制，影响用户体验，后续会持续优化。

- 支持 `front-matter` 语法的解析。

## v0.50.1

Happy New Year 2026! Thank you for your support in the past year♥️. In 2026, I will focus on refining existing features and addressing issues. I also hope for your continued support and valuable feedback.

This update brings many new features and bug fixes：

### Features: 

#### Application:

- Support for opening `multiple windows`.

- AI conversation refactored to `stream` output with a more user-friendly interface and interaction.

- Support for multiple system right-clicks to quickly open files with `MarkFlowy`.

- Application configuration files no longer use explicit JSON file storage; instead, they use the application's data storage for improved security.

- Support for interface scaling, configurable in `Settings - Display - Zoom Ratio` .

- Quick left/right movement of the currently open file editing page in the file tab bar.

#### Editor:

- `WYSIWYG` mode now supports parsing of Markdown reference syntax.

- `WYSIWYG` mode supports drag-and-drop image upload, defaulting to storage in the application's `${markflowyConfigPath}/assets/images` directory. The completed path can be viewed and modified in `Settings - Pictures`.

- `Source code` mode supports `tab` key indentation.

### Fixes:

- Fixed drag event conflicts when renaming files.

- Fixed `link` paste and copy format loss issues.

- Fixed `ordered list` numbering not recalculating across different paragraphs.

---

2026 新年快乐！感谢过去一年大家的支持♥️。在 2026，我会将主要精力放在现有功能的完善优化和 issues 处理上，同时也希望大家可以多多支持，提出宝贵的建议和反馈。

这次更新了诸多功能和修复了一些问题:

### 特性：

#### 应用:

- 支持打开多个窗口。

- AI 对话重构，改为流式输出，界面与交互更友好。

- 支持多次系统右键,使用 MarkFlowy 快速打开文件。

- 应用的配置文件不再使用显式的 json 文件储存，使用应用的数据存储，提高安全性。

- 支持设置界面的缩放，在 `设置 - 显示 - 缩放比例` 中设置。

- 文件标签栏左侧，支持快速左右移动当前打开的文件编辑页。

#### 编辑器:

- 所见即所得模式支持 Markdown 引用语法的解析。

- 所见即所得模式支持图片的拖拽上传，默认将存放在应用的 `${markflowyConfigPath}/assets/images` 目录。完成路径可以在 `设置 - 图片`中查看和修改。

- 源代码模式支持 `tab` 键缩进。

### 修复:

- 修复重命名文件时，拖拽事件冲突问题。

- 修复 link 粘贴和复制格式丢失问题。

- 修复 ordered list 的排序在不同段落中没有重新计算问题。

## v0.43.0

Features:

- support config ai request headers.

Fixed:

- Fix the mark matching condition.

---

特性:

- 支持配置 AI 请求头。

修复:

- 修复mark匹配条件。

## v0.42.0

Features:

- Support saving images to relative paths when pasting.

- Source code mode shortcuts remain consistent with WYSIWYG mode.

- Support `Google AI model` configuration.

- When pasting images, if pasting as `relative workspace` or `relative file` path and a workspace is open, the image path will be converted to relative path instead of the original absolute path.

- Support editing `textbundle (markdown)` format folders. When pasting images into Markdown within textbundle , images will be automatically copied to `textbundle/assets` .

Fixes:

- Fixed white screen issue during AI chat submission.

- Fixed the issue where old paths were used when pasting images after dragging and dropping files.

---

特性:

- 支持粘贴时，保存图片到相对当前文件路径。

- 源代码模式的快捷键保持与所见即所得模式下一致。

- 支持 Google AI 模型配置。

- 粘贴图片时，在粘贴为相对工作区或相对文件时，如果有打开的工作区，图片路径会变为相对路径返回，而不是原来的绝对路径。

- 支持 `textbundle (markdown)` 格式的文件夹编辑，当粘贴图片到 `textbundle` 中的 `Markdown` 时，图片会固定复制到 `textbundle/assets`。

修复:

- 修复 AI chat 提交时白屏问题。

- 修复拖拽文件后，粘贴图片时用的是旧路径。

## v0.41.0

Features:

- Supports line breaks in code blocks configured with `Wysiwyg` mode.

- React framework upgrade and performance optimization.

Fixes:

- Fixed an issue where an extra confirmation pop-up would appear when pasting.

- Optimized image node display.

- Optimized the scrolling display of the shortcut table in the small window.

---

特性:

- 支持配置 `Wysiwyg` 模式的代码块换行。

- react 框架升级，性能优化。

修复:

- 修复粘贴时会有额外的弹窗确认问题。

- 优化图片节点的显示。

- 优化快捷键表格在小窗口的滚动显示。

## v0.40.0

Long time no see! A huge upgrade has brought many features that everyone has been looking forward to.

Features:

- Completely upgraded interface, inspired by Apple’s design palette and made more compact.

- Editor now supports drag-and-drop to move elements.

- Custom keyboard shortcuts are now supported.

- Added shortcuts for quickly opening settings, quickly closing the current editing page, and hiding the app.

- The language switch will take effect immediately.

Fixes:

- Git-related commands are now invoked only when the workspace type requires it.

- Fixed auto-update failures on macOS AArch64.

- Improved input experience for math nodes.

---

好久不见，一次巨大的升级，带来了很多大家期待的功能。

特性：

- 界面全新升级，参考 Apple 设计色彩，并且更加紧凑。

- 编辑器支持拖拽移动元素。

- 支持自定义快捷键。

- 添加了快速打开设置、快速关闭当前编辑页、隐藏app等快捷键。

- 切换语言后，立即生效。

修复：

- 根据工作区的类型判断是否调用 git 相关命令。

- 修复 mac aarch64 的自动更新失败问题。

- math 节点的输入方式优化。

## v0.34.1

Features:

- Support setting the default editing mode when opening Markdown files in the editor.

- Support offline installation bundle for Windows.

- Support right-clicking on the blank area of the file tree to create new files and new folders.

Fixes:

- Enhance error handling during AI conversations to display error messages.

- Remove the default setting of baseUrl for OpenAI. If older versions encounter OpenAI request failures, try deleting the baseUrl setting first.

- Some style and performance optimizations.

---

特性：

- 支持设置编辑器打开 Markdown 文件时的默认编辑模式。

- 支持 Windows 的 offline 安装包。

- 支持右键文件书的空白地方创建新文件和新文件夹。

修复：

- 增强 AI 对话时的错误处理，显示错误信息。

- 取消 OpenAI 的 baseUrl 默认设置，老版本如果遇到 OpenAI 请求失败问题，可以先尝试删除 baseUrl 设置。

- 一些样式和性能优化。

## v0.33.0

Features:

- Support processing images when copying in the editor (e.g., copy as base64, save to local folder, save to workspace relative path).

- Support editing multiple files when the workspace is empty.

- Change the image in Markdown syntax to a node implementation, supporting drag to resize.

- Support Japanese language.

Fixes:

- Optimize the trigger conditions of the `Slash menu`.

---

特性：

- 支持在编辑器复制图片时，对其做处理（如复制为base64、保存到本地文件夹、保存到工作区相对路径）

- 支持在空工作区的时候，编辑多个文件

- Markdown 语法的图片改为 node 实现方式，支持拖拽调整大小

- 支持日语

修复：

- 对 Slash 菜单的触发条件做了优化。

## v0.32.0

Features:

- Support Math node for mathematical formulas.

- Support softbreak (single line break), which can be inserted with `Shift + Enter` or `mod + Enter`. Pressing `Enter` directly will insert a new paragraph (double line break).

- Support copying code block content.

- Image loading supports absolute paths, prioritizing relative paths first.

Fixes:

- Optimize the trigger conditions of the `Slash menu` to be compatible with more language keyboards.

---

特性：

- 支持 Math 数学公式节点。

- 支持 softbreak（单换行符），可以通过 `Shift + Enter` 或 `mod + Enter` 插入，直接 `Enter` 则插入新的段落（双换行符）。

- 支持复制代码块内容。

- 图片加载支持绝对路径，优先尝试相对路径。

修复：

- 对 Slash 菜单的触发条件做了优化，兼容更多语言键盘。

## v0.31.0

Features:

- The slash menu supports search and enhanced directional movement.

- The original file path is changed to display the last update time, and supports clicking to view file size and other information.

Fixes:

- Fix the issue that image elements cannot be loaded in base64 format.

- Fix the issue that the slash menu cannot be invoked with the Chinese input method.

---

特性：

- Slash 菜单支持搜索，并且加强了方向移动。

- 原有的文件路径改为显示上次更新时间，支持点击查看文件大小等信息。

修复：

- 修复图片元素无法加载 base64 格式的问题。

- 修复中文输入法无法唤起 slash 菜单的问题。

## v0.30.2

Fixes:

- Fix the issue of Chinese input not taking effect in specific situations on macOS.

---

修复：

- 修复 macOS 特定情况下中文输入无效的问题。

## v0.30.1

Features:

- Support distinguishing between git remote and git local.

Fixes:

- Some style optimizations.

---

特性：

- 同步方式区分 git 远程和 git 本地。

修复：

- 一些样式优化。

## v0.30.0

Features:

- Support refresh folder data.

- Support pull changes from remote Git repository.

- In Table, arrow up/down keys move rows, left/right keys move columns.

Fixes:

- Fix the issue of inserting a table when editing `-` + `space` in Table

- Some style and performance optimizations.

---

特性：

- 支持刷新文件夹数据。

- 支持同步远程 Git 仓库的更改。

- Table 内方向键改为上下键移动行，左右键移动列。

修复：

- 修复 Table 中编辑 `-` + `空格` 时会插入表格的问题。

- 一些样式与性能优化。

## v0.29.0

Features:

- Support quick management of Git repositories, such as staging, committing, and pushing (beta version, welcome to discuss features or report issues on GitHub).

- When exiting the application, check for unsaved files and prompt the user to save or discard changes.

- Confirm whether to cancel or save when renaming a file loses focus through a popup.

- Layout adjustments and style optimizations.

- Update the update check to support UpgradeLink nodes, improving update speed for users in China.

Fixes:

- Fix the positioning issue of the table's menu button.

---

特性：

- 支持 Git 仓库的快捷管理，如暂存、提交、推送（beta版，欢迎在 Github issue 中讨论特性或反馈问题）

- 退出应用时，检查未保存的文件，提示用户保存或放弃更改。

- 重命名文件失去焦点时，通过弹窗确认是取消还是保存。

- 布局调整和样式优化。

- 检查更新支持 UpgradeLink 节点，提升中国用户的更新速度。

修复：

- 修复表格的菜单按钮定位问题。

## v0.28.3

Fixes:

- Fix the issue of losing format when pasting Excel data.

- Optimize the display of the bottom status bar and adjust it to display on the right side.

---

修复：

- 修复粘贴 excel 时格式丢失的问题。

- 优化底部状态栏显示和调整到右侧显示。

## v0.28.1

Features:

- Support folding file trees and quick positioning of file tree focus.

- Adjust EditorCount positioning and opacity

---

特性：

- 支持折叠文件树和快速定位文件树焦点。

- 调整文件字数统计的位置和透明度。

## v0.27.1

Fixes:

- fix the table of contents link not working when clicking on the heading node.

---

修复：

- 修复点击标题节点时链接跳转不生效的问题。

## v0.27.0

Features:

- Enhance WYSIWYG editor toolbar.

- Optimize the problem of long stuck opening of large folders.

---

特性：

- 增强所见即所得编辑器工具栏。

- 优化大文件夹打开时长卡顿的问题。

## v0.26.0

Features:

- Support open and edit .txt files.

Fixes:

- Fallback Tauri version to fix image loading failure issue.

- The accent color changes brighter in dark mode.

- Improve image file preview style.

---

特性：

- 支持打开和编辑 .txt 文件。

修复：

- 回退 Tauri 版本以修复图片加载失败的问题。

- 深色模式下强调色变亮的问题。

- 优化图片文件预览样式。

## v0.25.0

Features:

- Support AI generation within documents, create AI nodes through slash menu.

Fixes:

- Fix font list loading error.

---

特性：

- 支持在文档内生成 AI 节点，通过斜杠菜单创建。

修复：

- 修复字体列表加载错误的问题。

## v0.24.0

Happy International Labor Day, everyone！

Features:

- Support opening files through the `Open with` menu.

- Support drag and drop folder in app icon to open.

Fixes:

- Fix input chinese cursor instability in chrome.

- Fix json file edit highlight error.

---

祝大家国际劳动节快乐！

特性：

- 支持通过文件的 `打开方式` 菜单打开文件。

- 支持将文件夹拖放到应用图标上打开。

修复：

- 修复在 Chrome 中输入中文时光标不稳定的问题。

- 修复 JSON 文件编辑高亮错误的问题。

## v0.23.1

Features:

- Support custom editor font family.

- Support reset app settings.

- Change default code font to Fira Code.

Fixes:

- Fix create new file display empty.

---

特性：

- 支持自定义编辑器字体。

- 支持重置应用设置。

- 将默认代码字体更改为 Fira Code。

修复：

- 修复新建文件显示空白的问题。

## v0.22.1

Features:

- Support opening images and JSON files.

- Use xdg standards's config file path, in linux and macOS.

Fixes:

- The issue of the preview mode not taking effect when switching to WYSIWYG mode.

- Optimized error handling and crash issues.

---

特性：

- 支持打开图片和 JSON 文件。

- 在 Linux 和 macOS 中使用 xdg 标准的配置文件路径。

修复：

- 预览模式在所见即所得模式切换不生效的问题。

- 优化错误处理和崩溃问题。

## v0.21.0

Features:

- Support opening individual files.

- Support display editing file full path in the editor.

Fix:

- Fix the issue of AI translation and summary not taking effect.

- Fix the issue of multiple editor instances causing paste failure.

- Improve the performance and ui of the editor.

---

特性：

- 支持打开单个文件。

- 支持在编辑器中显示正在编辑的文件的完整路径。

修复：

- 修复 AI 翻译、摘要没生效的问题。

- 修复多个实例导致粘贴失败的问题。

- 优化编辑器性能和样式。

## v0.20.0

Features:

- Support DeepSeek and Ollama AI providers.

- Support Mermaid diagram node.

Fixes:

- Fixed the issue where the content of the HTML Inline node may be incomplete during parsing.

---

特性：

- 支持 DeepSeek 和 Ollama AI 服务商。

- 支持 Mermaid 图表节点。

修复：

- 修复解析 HTML 内联节点时内容可能不完整的问题。

## v0.19.0

Features:

- Supplement error capture and reporting

Fixes:

- Fixed the issue where inlining HTML tags in the **Heading** node would result in errors.

## v0.18.1

Features:

- Support create file when workspace is empty.

- Improve ui display and layout.

## v0.17.0

Features:

- Support export markdown file to html.

- Support export markdown file to image.

- Support duplicate file.

- Optimize the performance of the editor.

## v0.16.0

Features:

- Support drag and drop file node to move.

- Add Spanish translations.

## v0.15.0

Features:

- Add support for customize "chatgpt" api base url and model lists. (#731)

- Update tauri to stable version 2.0.1.

Fixes:

- Fix language settings can not select.

## v0.14.0

Features:

- Improve html inline editing experience.

## v0.13.1

Features:

- Support trash file and folder.

- Improve html image node loading display.

Fixes:

- revert html inline node parse method.

## v0.12.3

Fixes:

- Init layout visible status when open app.

- Prevent default behavior of shortcut keys.

- Stuck when adjusting file tree size on WindowsOS.

## v0.12.0

Features:

- Add right bar to show table of content.

- Support show table of content in source code mode.

Fixes:

- Search result display error when paragraph has inline node.

## v0.11.3

Fixes:

- Preview mode load some image error.

- Updater does not work on WindowsOS.

## v0.11.2

Fixes:

- Some image can't load.

## v0.11.1

> In order to understand the current operation of the app, we have integrated the most basic user statistics.

Features:

- Support setting editor font size and line height.

- When hovering over a heading node, the level prefix will be displayed.

- Titlebar display active file name and edit state.

- Support restore window state(e.g size, position).

Fixes:

- The copied image link should not be processed.

- when users new a file or new a folder, all opened files should not be forced to close.

- when click rename input , cursor should not blur.

## v0.10.2

Features:

- Explorer support create folder.

- Explorer support rename file or folder.

Fixes:

- Long file name display optimization.

- problem with displaying line breaks in the table for `br`.

- Titlebar window maximize button display error.

- Some ui and ux optimization, Theme colors optimization.

## v0.9.2

Fixes:

- New files are not allowed temporarily. When the workspace is empty.

## v0.9.1

Fixes:

- Fixed cmd + A don't work in codemirror node.

- Fixed codemirror history is not effective globally.

## v0.9.0

Features:

- Support preview mode

- Better html inline node

- Add tooltip to sidebar item.

Fixes:

- Fixed the table of contents doesn't refresh while switching different md files.

- Fixed reference text not show in editor.

- Some ui and ux optimization.

## v0.8.0

Features:

- Support Table column and row selection.

- Support ChatGPT get post summary.

- Support ChatGPT translate post.

- Multi-language support French.

Fixes:

- Code block lang menu style error.

- Codemirror highlight error.

- Some ui and ux optimize.

## v0.7.7

Fixes:

- Editor performance optimization.
- Chinese translation supplement.

## v0.7.6

Features:

- Support custom theme.

- Support add file to root folder.

- Html Image and Iframe inlinnode, and can resize.

- Support table of content level display

- Support editarea full width setting.

- Support slash menu for commands.

Fixes:

- Some image load error.

- Delete file should confirm.

- Clipboard paste error.

- Some ui bugs.

## v0.7.5

updater test
