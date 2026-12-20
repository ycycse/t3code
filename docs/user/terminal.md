# Terminal

T3 Code includes integrated terminals running on the environment's host machine, with persistent scrollback across reconnects.

## Independent terminal workspace

Choose **New terminal workspace** next to the sidebar search field to create a named workspace. To return to the last workspace, click its name in the sidebar or search for `tmux` in the command palette. The workspace runs on the primary host. Switching chats leaves your terminals running.

- Choose **New shell** for a regular terminal. Use **+** to open additional tabs.
- With tmux installed on the host, enter a new or existing session name and choose **Open tmux**. Use `tmux ls` in a regular shell to see active sessions. Close the tmux tab or press `Ctrl+B` followed by `D` with the default tmux bindings to detach. Select its sidebar card to reattach.
- Select output, right-click, and choose **Add to chat**. Review the excerpt and search by thread or project. The selection is appended to the chosen draft as a terminal reference for a native thread or a text block for a WAgent session. Review the draft for sensitive output before sending.

### Switch or end tmux sessions

Project view shows the terminal cards assigned to the selected projects. In flat view, clear the project filter to see all terminal cards. Each workspace card returns to its last selected tab. Hover over the workspace name to see the tabs, with a dot beside the active one. Choose the pencil to rename it. Sessions on the primary host’s default tmux socket that have no tab yet appear as individual cards, including sessions started outside the app. Choose one to attach it to the current workspace. If the active pane is inside a project, the card shows the project icon beside a small terminal icon. Hover to see the project name and connection status. For nested projects, the closest enclosing project wins. Search by session or project name, then use the arrow keys and Enter to open a result.

Drag a terminal card to the upper or lower half of a conversation to insert it before or after that row. Drop on a thread group or project heading to place it inside. In project view, drop on **Top level** to move it out. Flat and project views remember their positions independently on this device. Drag tabs horizontally to reorder them within a workspace. Moving a card or tab keeps the same terminal connection.

**Attached** means at least one client is connected. **Detached** sessions keep running and stay in the sidebar. The list refreshes while you use the app and drops ended sessions. SSH sessions on other machines and custom tmux sockets have separate lists.

To stop a session, choose **End tmux session** at the bottom right of the terminal, or hover over an individual session card and choose the trash icon. Check the session name and confirm. This closes all its windows for everyone connected. Running jobs can stop and unsaved work can be lost. To keep jobs running, use the **×** on the tab to detach instead.

## Choose a shell

Set `T3CODE_TERMINAL_SHELL` in the T3 server's environment to an executable name or full path (no quotes or arguments) to override the platform default shell for new terminals. This does not affect agent commands or project setup/settle scripts.

Example for Git Bash on Windows (PowerShell, then fully quit and reopen T3 Code):

```powershell
[Environment]::SetEnvironmentVariable('T3CODE_TERMINAL_SHELL', 'C:\Program Files\Git\bin\bash.exe', 'User')
```

> Note: Use `bin\bash.exe`, not `git-bash.exe`. Remove with `$null` to restore the default.

## Scrollback and navigation

Each terminal retains up to **5,000 lines** and **8 MiB** of scrollback on the server.

| Action                     | macOS                              | Windows / Linux                            |
| -------------------------- | ---------------------------------- | ------------------------------------------ |
| Scroll page up/down        | `Shift+PageUp` / `Shift+PageDown`  | `Shift+PageUp` / `Shift+PageDown`          |
| Jump to start / latest     | `Cmd+Shift+Home` / `Cmd+Shift+End` | `Ctrl+Shift+Home` / `Ctrl+Shift+End`       |
| Select all retained output | `Cmd+A`                            | `Ctrl+Shift+A` (`Ctrl+A` stays shell home) |
| Next / previous terminal   | `Cmd+Shift+]` / `Cmd+Shift+[`      | `Ctrl+Alt+]` / `Ctrl+Alt+[`                |

On iOS/iPadOS, long-press the terminal to paste or choose **Select Text**.

## fish shell

T3 Code launches `fish` with `no-query-term` to avoid startup delays, which overrides universal `fish_features`. To keep custom flags or re-enable `query-term`, export `fish_features` in the environment that launches T3 Code.
