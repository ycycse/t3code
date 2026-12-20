# Remote access

Drive T3 Code from your phone, browser (`app.t3.codes`), or another desktop app while your agents run on a host computer or server. The host must stay awake and running while you work.

## T3 Connect (recommended)

T3 Connect links your host to your other devices without router port-forwarding.

- **Desktop host**: Open **Settings → Sharing & access**, sign in, and turn on **T3 Connect** (note: closing the desktop app's last window stops its local server—use the [background service](./background-service.md) for unattended access).
- **CLI / headless host**: Run `t3 up` (or `t3 connect` / `t3 up --connect --lan --yes` for non-interactive scripts) and complete the printed sign-in link on any device. Check status with `t3 status [--json]`.
- **Other devices**: Sign in to the same T3 Connect account. Every environment on the account is added and connects by itself. To leave one out on a device, switch it off or remove it in **Settings → Environments**. A removed environment stays removed on that device until you add it again or sign out.

### Add a machine without signing in on it

On the machine you want to add, run this command with a verified email address on your T3 account. Check the address carefully. Whoever owns it can approve the request and control this machine.

```sh
t3 connect --for you@example.com
```

Save the code the command prints. You can close the terminal. Within 7 days, open your account menu → **T3 Connect** on a signed-in device. Check that the code matches before you approve the machine. The background service connects it automatically.

Run `t3 connect request status` to check progress or `t3 connect request cancel` to withdraw the request. If setup fails after the machine uses your approval, run the command again and approve the new code.

### Name your environments

Environments use their machine's name. To rename one on every device, choose **Rename…** from its menu in **Settings → Environments**, run `t3 environment name "Big Box"` on the host, or set `"environmentName"` in its `userdata/settings.json`. Connected devices show the new name right away.

### Approve new devices

By default, any device signed into your T3 Connect account can connect. Turn on **Require approval for new devices** in **Settings → Sharing & access** on the host so new devices must present a short code (valid 10 minutes) that you approve from an existing device or via `t3 auth connect-device approve <code>`. Revoke devices anytime in **Settings → Sharing & access** or `t3 auth connect-device revoke <code>`.

### More machines with T3 Chat

Free T3 Connect accounts can link up to **3 host machines** (phones and browsers don't count). Link a paid T3 Chat account from your account menu → **T3 Chat → Link T3 Chat** to raise the limit to **10** (Pro) or **100** (Premier).

## Pair over a LAN or private network

- **Desktop host**: Enable **Settings → Sharing & access → Network access** (restarts desktop) and create a one-time pairing link.
- **CLI host**: Run `t3 up --lan` (background service) or `t3 serve --lan` (foreground), then run `t3 pair` to generate a QR code / pairing URL (`t3code://pair` opens directly in the desktop app).
- **Hosted web app (`app.t3.codes`)**: Requires an HTTPS endpoint (T3 Connect or Tailscale HTTPS). For plain HTTP on a LAN, open the direct pairing URL in a local browser or pair from the desktop/mobile app. For custom CAs on Android, install the CA certificate in Android security settings.
- **Session lifetime**: Paired devices stay signed in while active; sessions unused for 30 days must re-pair.

### Reach one machine several ways

A host can have multiple routes (LAN, Tailscale, VPN, public URL, SSH, T3 Connect). T3 Code automatically learns LAN and Tailscale routes when network access is enabled, connects over the fastest working route, and switches back to higher-priority routes when you return home. On Android, connections follow the saved order. For example, placing LAN and Tailscale above T3 Connect gives both direct routes time to respond before the app tries the relay. Reorder or add routes in **Settings → Environments** (**Add route**).

Routes T3 Code finds for a machine you added through T3 Connect still sign in through T3 Connect, so they stop working if T3 Connect is unreachable. To make one independent, choose **Pair directly** on that route while you are connected through T3 Connect. The button appears only when the machine runs a T3 Code version that supports it; update the machine if you don't see it. The host then lists this device under **Sharing & access** like any paired device, and you can revoke it there. Signing out of T3 Connect, or switching accounts, removes these routes from the device.

### Tailscale HTTPS

Join both devices to a tailnet with [MagicDNS and HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) enabled (on Linux, grant [operator permission](https://tailscale.com/docs/reference/troubleshooting/linux/linux-operator-permission)).

- **Desktop**: Enable **Settings → Sharing & access → Tailscale HTTPS**. In WSL-only mode, sign in to Tailscale on Windows and keep WSL localhost forwarding enabled.
- **CLI**: Run `t3 serve --tailscale-serve` or `t3 pair --tailscale` (use `--tailscale-serve-port` if 443 is taken; remove with `tailscale serve --https=443 --set-path=/ off`).

### Balance new threads across machines

On web and desktop with 2+ connected machines, enable **Settings → Environments → Load balancing** (per client) to auto-select a host for new threads in shared projects. Set each machine to **Prefer**, **Normal**, **Less often**, or **Manual only**.

### Machines that are often offline

T3 Code learns which machines stay online. A machine that is online less than 22 hours on most days, such as a laptop, counts as often offline after two days of use. While another machine is connected or connecting, mobile loads without waiting for it and does not report it as failing to connect. Load balancing picks it only when no other machine can take the thread, also while it is online. There is no setting.

## WAgent shared sessions on desktop

To turn off the integration on this desktop, go to **Settings → General → Sidebar** and switch off **WAgent**. This disconnects Companion, closes its web windows and hides shared sessions from the sidebar, search, providers and terminal quote destinations. Local chats and tmux remain available. Remote sessions keep running.

To reconnect, turn on **Shared sessions** in the same place and sign in again. The switch stays off across restarts until you turn it on. Unsent chat drafts can be recovered by signing back into the same account on the same server before you close or reload the app. Save any drafts in Companion web windows before switching off.

Select the purple Will icon beside sidebar search or open **Settings → Providers → WAgent** on the primary device. Enter the origin of your existing Companion service (for example, `https://wagent.example.com`) and sign in with your Companion credentials. Use HTTPS when available. HTTP exposes credentials, session cookies and messages to the network.

Once connected, select the purple Will icon to create a shared session. Select **Shared sessions** in that dialog to clear local filters and return to your sessions. To start in the current remote project, choose **WAgent → New WAgent session** in the chat header. Check the remote directory, agent, account and workgroup, then select **Create and open**. Expand **Permissions** to choose the launch settings offered for this agent. Leave them at **Default** to use the server configuration. A new session starts with an empty conversation. The pencil starts a local thread unless you have filtered the sidebar to a single WAgent project.

Open **Projects** next to sidebar search. Search for a workgroup or project name, Shift-click to select multiple projects, or select **All projects** to reset the filter. **Group by project** shows collapsible folders for local and remote projects. Two WAgent workgroups using the same directory get separate folders. Hover over a folder and select **+** to start a session with its directory and workgroup already selected.

To ask a separate question while a shared session is running, select **Temporary chat** in the header or enter `/btw question` or `/side question` and confirm in the dialog. The command stays in the composer until delivery is confirmed. Use **Check status** to look up a missing receipt without resending the question.

- **Codex** starts a branch with the current context. The branch has its own messages and approvals. Both chats can change the same files. Use the back arrow to return to the main chat, then **Temporary chat** to reopen a branch. **End temporary chat** stops work on that branch, cancels its queue and archives it with its history intact.
- **Claude** supports text questions in the dialog if the server advertises `claude-side-question`. You can view the answer or cancel a pending question there.

If creation is unconfirmed, select **Check status**. This looks up the original request without sending another one. Closing the dialog keeps that request in memory while signed in. Check your session list before you stop tracking the request. Stopping tracking does not stop a remote agent. The WAgent menu also contains **Refresh** and **Disconnect**.

Select the list icon beside **WAgent** in the chat header to toggle **Thread details**. On macOS the default shortcut is `Cmd+Shift+B`. The panel shows session information supplied by Companion. Enable **Usage limits** and **Context window** in **Settings → Appearance → Thread details** to see the current quota and remaining context when available. Expired or mismatched quota snapshots are hidden.

Select the model name under the message editor to change **Model and reasoning** in an existing session. Companion supplies the choices. Codex saves the model and reasoning effort together and may also offer speed and mode. A running turn can accept some changes immediately. The composer reports changes that take effect next turn. Other agents can offer separate model and effort controls when idle. Save one change at a time and wait for the remote state to refresh.

While a turn runs, use the primary action to steer or queue when offered. If both are available, use the alternate send shortcut or modifier-click to queue. Claude may deliver a supplement to a new turn. With an empty editor, the stop button interrupts the active turn when supported. Queued messages can still run.

Review a pending command above the composer. Check the reason, command and working directory before choosing an action. **Decline and stop turn** also stops the requesting turn. File approvals require a complete patch. For a permission grant, check the requested access and choose the duration. A pending request can block sending while you edit a draft. If another client changed or resolved it, check the refreshed request.

Select the shield beside the model to open **Permissions**. For Codex you can change the sandbox, approval policy and reviewer when Companion offers those settings. The sandbox and policy change next turn. The reviewer can change for later requests in the current turn. Pending requests keep their original reviewer. **Never ask** blocks actions that require approval. Other agents can offer a permission mode when the session is idle.

Select **WAgent → Open WAgent Web** or the window icon in the composer to answer unsupported forms, upload attachments, inspect files or use other features offered by the connected Companion. The isolated window shares this login and opens the same session. T3 refreshes on return. Drafts are separate. The window restricts requests to the server origin, blocks popups and closes on disconnect.

The most recently updated active session opens on sign-in. Shared sessions appear alongside local threads in the sidebar and in search results. Look for the purple Will mark on shared sessions and a laptop on local ones. Hover over the Will mark to see the host, or over a local card to see the device name. The project icon comes first, with the Will mark or laptop after the project name. Local projects keep their chosen icons and shared projects use initials. In folder layout, both icons appear once in the project heading. The composer shows the remote agent and its model. Read earlier turns, follow updates and send text with your usual T3 shortcut when the remote agent is ready. If delivery is uncertain, check the conversation before retrying. The app never retries a send automatically.

Right-click a shared session or open its chat header menu to pin or unpin it (default shortcut on Mac `⌘⇧P`). Drag to reorder it alongside local threads. Snooze, mark unread and rename also work locally. Renaming sets a personal alias and leaves the shared title unchanged.

Choose **Projects → Organize projects** to create folders and subfolders. Assign local and WAgent projects to folders and select **Done** to see the full grouped sidebar. Removing a folder promotes its contents one level. The layout stays on this client and leaves files and remote workgroups in place.

Right-click a shared thread and select **Archive** to update its status on Companion. The change is visible to other clients. History and running jobs are preserved. To restore a thread, connect to the same Companion and choose **WAgent → Archived threads**. In the all-projects settings view, select **Unarchive** in the WAgent section. This requires support for session metadata on Companion.

Hover over a shared session and select the check mark, or right-click and choose **Settle thread**. To bring it back, expand **Settled** and choose **Un-settle thread**. Sending a message or detecting new activity also brings a session back. These marks are local to this desktop profile, server and account. They do not stop, archive or delete shared sessions.

Local threads stay in T3 Code. WAgent holds its own history and runs the remote agent. The desktop uses Companion HTTP and server-sent events for shared sessions. It does not register an ACP provider in the local model picker. This connection requires neither SSH nor a T3 installation on the remote machine. The desktop remembers the server address and local organization marks. Drafts stay in memory.

**Stay signed in on this device** is on by default. The desktop encrypts the Companion session on this device and checks it when you reopen the app. It never saves your password. Clear the checkbox on a shared computer. If the network is unavailable, reconnect and select **Retry**. If the Companion server restarts or revokes the session, sign in again.

**Disconnect** clears the saved session and drafts. Turning off **Shared sessions** also removes the saved login.

### Personal Apple Silicon build

Download the arm64 disk image from [T3 WAgent releases](https://github.com/ycycse/t3code/releases/latest). Drag **T3 WAgent.app** to a writable Applications folder, eject the disk image and open the installed copy. This community build has an ad hoc signature and no Apple notarization. It keeps its own profile and requires your own Companion server address and account.

Starting with Build 11, **T3 WAgent (Beta) → Check for Updates…** checks this fork’s latest GitHub release. Confirm the download, save your drafts and confirm the restart after verification. Older builds can install Build 11 through their existing local update folder or by replacing the app manually. If you used a development profile, keep that directory and point `~/Library/Application Support/T3 WAgent/profile` to it before first launch on Build 11.

## Desktop-managed SSH

In the desktop app, open **Settings → Environments → Add environment → SSH** and enter a host or SSH alias (e.g. `user@example.com`). T3 Code downloads its runtime to `~/.t3/runtime` on the Linux or Apple Silicon macOS host, starts or reuses a server, and manages port forwarding automatically.

- Provider CLIs must be on a non-interactive login shell's `PATH` (check with `ssh user@example.com 'sh -lc "command -v claude codex"'`).
- For 2FA/Duo hosts on macOS/Linux, enable SSH `ControlMaster` in `~/.ssh/config` and open a terminal SSH session first.
- Revoke unused SSH sessions in **Settings → Sharing & access** or `t3 auth session revoke <id>`.
- If you open the T3 Code app on the host itself while a server started over SSH uses the host's default T3 home, the app stops that server and uses the home, and the SSH environment reconnects to the app's server. This interrupts work running on that server. A server from a newer T3 Code version is left running, and the app explains how to stop it.

## Browser on a remote environment

Browser tabs belong to the host environment so you and your agents share them from any device.

- **Streaming & local loading**: Web and mobile stream tabs from the host. In the desktop app, tabs you open for a remote environment load locally while routing `localhost` requests to the host over the **preview tunnel** (so element picker and annotations work locally).
- **Port forwarding (desktop)**: Forward any remote host port to your local `localhost` via the thread's **Servers** list or **Forwarded ports** in the command palette (`Cmd/Ctrl-click` forwards and opens in your browser).
- **Open on this device (mobile)**: Tap **Open on this device** on a streamed `localhost` tab or long-press a `localhost` link in chat for native touch scrolling.
- **Disable preview tunnel**: Turn off **Settings → Sharing & access → Preview tunnel** on the host (or via [managed policy](./managed-policy.md#other-capabilities)) to disable port forwarding and **Open on this device** (streamed tabs continue working).
- **Take control**: Click **Take control** before typing into an agent's tab, and release control when done.
- **Local servers**: T3 Code lists listening ports from your terminals and agents as `http://localhost:<port>` (set a script's **Preview URL** for HTTPS or subpaths). Disable discovery with `T3CODE_PORT_DISCOVERY=0`.

### Browser host setup

The first server browser tab downloads ~120 MB headless Chromium (shared with [HTML renders](./html-renders.md)). On Ubuntu 23.10+ or minimal Linux containers, run the one-time setup command on the host:

```sh
sudo t3 browser setup
```

This installs an AppArmor profile for Chrome's sandbox plus missing libraries and fonts. Never run the T3 server as root (Chrome's sandbox rejects root); if sandboxing is impossible on your host, set `T3CODE_SERVER_BROWSER_SANDBOX=0` in the server environment and restart.

## Link another environment

Link two T3 Code machines so agents on one can launch, message, delegate to, and manage threads on the other.

1. On the source machine, open **Settings → Environments → Linked environments → Link** (or drag from one machine's `+` to another on the Environments map, or run `t3 environment link <address> --pairing-code <code> --access <mode>`). Use **Link several…** or `--from <file>` for batch linking. Update both machines first: older versions refuse links unless **Settings → Labs → Linked environments** is on (or `"linkedEnvironmentsEnabled": true` in `userdata/settings.json`).
2. Links are one-way (tick **Also link … back** for two-way) and do not chain. Links expire after 30 days of inactivity and can be revoked in **Settings → Sharing & access** or **Forget**.

- **Access boundary**: Agents never get more permissions on the target than the link's access level or their own thread mode. Below Full access, linked agents can only modify threads they started and skip project setup scripts.
- **Delegation**: Agents can target a linked machine with `delegate_task`, or ask you to link an unlinked machine via an in-thread approval card.

### Read a linked machine's threads

Open a delegated task or thread link on a linked machine to follow it live (read-only) in the right panel without pairing your client directly. Click **Connect to interact** to pair and take action (one-click if the link has Full access and you can manage access). Files, images, and HTML renders stay on the remote machine until you connect directly.

### Continue a thread on another machine

A thread can move to a linked machine with its conversation and its code: commits you have not pushed, uncommitted edits and new files. Choose **Continue on another machine** from the thread's menu or the command palette (the thread's long-press menu on mobile), then pick the machine. The thread has to be idle.

You can also tell the agent to move it, for example "I need to wrap up, move this to my VPS". The agent can only ask: a card in the thread lets you pick the machine and confirm, or decline. Once you accept, the agent finishes its reply, then the thread moves and picks up where it said it would. Sending a message before then cancels the move.

If you choose a machine this app is connected to and it still needs a link, you can set up that link from the move card. If the project is missing, choose **Add project and move** to clone it on the destination as part of the move.

The thread continues there in a new worktree of the project with the same repository, and the copy here becomes read-only with a way to open it there. If the thread's branch is already checked out on the other machine, that checkout is left alone and the new worktree starts without a branch, on the thread's commit. Scheduled tasks that send to the thread stay on this machine and turn off the next time they run, so create them again on the other machine. Ignored files such as `.env` stay behind, and a move larger than 50 MB asks you to push the branch first. A long conversation arrives with its most recent messages. Submodules are checked out on the other machine from their remotes according to its worktree submodule setting (a move with uncommitted submodule or parent gitlink changes is refused if that setting is **Skip**—commit the parent gitlink change or choose another submodule setting on the other machine), so commit and push any changes inside a submodule first; run `git submodule init -- <path>` there if you later run Git submodule commands in the moved worktree.

If the other machine's branch is not checked out there and has commits this one lacks, the move is refused and nothing changes on either side. A thread whose folder is not a Git repository with at least one commit cannot move.

Update T3 Code on both machines before moving a thread with Git LFS files or subagent branches. Stage any renames, copies or deletions of LFS files before moving. Commit and push new or changed LFS content first. LFS files inside a submodule cannot move.

Git LFS files arrive as pointers. To download their contents, the other machine needs Git LFS installed and a trusted LFS endpoint. If the agent cannot verify the endpoint, it will ask you to confirm it before downloading.

Let subagents finish or stop them before moving. Their threads stay on the original machine. The conversation brings their tasks and last reports, with shorter summaries for older tasks when space is limited.

If a subagent’s separate checkout has only pushed commits that the thread’s branch lacks, the report gives the remote commit. Unpushed work travels as a branch named `t3code/moved/…`. Its last commit includes any uncommitted changes. If the staged version differed, the preceding commit preserves it. These branches travel with the thread on later moves. The report lists work left behind, for example when a checkout contains unpushed LFS files or the bundle would exceed 50 MB.

If the other machine has one of these subagent branches checked out at a different commit, the move is refused. Switch that worktree to another branch before you try again.

Over a link with less than full access, the thread arrives limited the way that link's delegated work is: it runs at most in the link's mode, and its agent cannot change your other threads there or use that machine's links. Moving it from an app that is also connected to the other machine lifts this. Otherwise open the thread there and choose **Make it a normal thread**.

## Manage or revoke access

Manage pairing links and active client sessions in **Settings → Sharing & access** or via `t3 auth --help`.

- **Scoped tokens**: Pass `--scope <scope>` (repeatable) to `t3 pair`, `t3 auth pairing create`, or `t3 auth session issue` to restrict permissions (e.g. `orchestration:read`, `source-control:write`, `filesystem:read`, `filesystem:write`, `terminal:operate`, `relay:configure`). Re-pair with a fresh link to change an existing client's scopes.
- **Deregister from T3 Connect**: Open your account menu → **T3 Connect → Deregister** (or `t3 connect unlink` / `t3 connect logout` on CLI hosts). Idle tunnels are automatically cleaned up after 5–10 minutes offline and recreated on reconnect (hosts on older versions offline for 7+ days need an update first).
- Treat pairing URLs and codes as passwords—never paste them into logs or screenshots.

## Desktop app as a remote only

Switch off **Settings → Environments → Local environment** in the desktop app to run with no local server, WSL backend, or incoming connections while continuing to drive remote hosts (if a local background service uses the same T3 home, **Open in** still works locally).

## Troubleshooting

See [T3 Connect troubleshooting](./t3-connect-troubleshooting.md) for step-by-step connection diagnostics, and [Outside agents](./outside-agents.md) for MCP connections.
