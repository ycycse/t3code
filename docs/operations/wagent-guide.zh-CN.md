# T3 WAgent 桌面版开发与发布指南

这是 [ycycse/t3code](https://github.com/ycycse/t3code) 的 Apple 芯片 Mac 分支。桌面端基于 T3 Code `v0.1.16`，把已有的 WAgent Companion 共享会话接到 T3。你可以只用本地会话、tmux 和文件阅读器。

| 我想做什么            | 从这里开始                | 需要发布私钥吗     |
| --------------------- | ------------------------- | ------------------ |
| 直接使用              | [安装与连接](#安装与连接) | 不需要             |
| 改代码、跑测试        | [本地开发](#本地开发)     | 不需要             |
| 生成可运行的 Mac 应用 | [本地试装](#本地试装)     | 不需要             |
| 给已有用户推送更新    | [发布更新](#发布更新)     | 需要原发布方的私钥 |
| 维护自己的发行版      | [独立发行](#独立发行)     | 使用自己的密钥     |

## 安装与连接

1. 从 [GitHub Releases](https://github.com/ycycse/t3code/releases/latest) 下载 `T3-WAgent-<构建号>-arm64.dmg`。将 `T3 WAgent.app` 拖到可写的应用程序目录，推出镜像，再启动安装的副本。请保持文件名不变，更新器按这个名称识别安装位置。社区包使用 ad hoc 签名，未经过 Apple 公证。
2. 只用本地功能时，打开一个本机项目即可。需要共享会话时，点击侧栏搜索框旁的紫色图标，或在本机的 **设置 → 智能体提供方 → WAgent** 中连接。输入自己部署的 Companion 根地址，例如 `https://companion.example.org`，不要附加路径、查询参数或账号。优先使用 HTTPS。
3. 登录后可从侧栏打开共享会话，点紫色加号新建远端会话。点项目旁的「＋」也可以选在 WAgent 上运行。要引用终端输出，打开 **终端工作区**，选中输出并右键选择 **添加到聊天**，检查目标和内容后再发送。在本地项目或支持文件浏览的 WAgent 会话中按 **⌘O** 可打开文件阅读器。

默认勾选「在此设备上保持登录」。桌面端用系统安全存储加密保存当前 Companion 的会话凭据，不保存密码。重启后会自动验证会话并恢复侧栏。临时断网可点击「重试」。在共用电脑上可取消勾选，关闭应用后需重新登录。点「断开连接」或在设置里关闭 WAgent 会清除本机保存的会话。若 Companion 重启或会话被撤销，需要再次登录。

桌面端通过 HTTP 和 SSE 访问 Companion。安装或更新桌面端不会安装或升级服务器。默认数据目录为 `~/Library/Application Support/T3 WAgent/profile`。从 Build 11 起，应用菜单里的 **检查更新** 读取本仓库的最新正式版，安装前会请你确认重启。先保存草稿。

更多操作见 [共享会话和权限](../user/remote-access.md#wagent-shared-sessions-on-desktop) 与 [tmux、分离和结束会话](../user/terminal.md#independent-terminal-workspace)。

### 组织多个项目

点击侧栏搜索框旁的文件夹，按工作组、项目名或目录路径搜索。单击只看一个项目，按住 Shift 点击可多选，选择「所有项目」可清空筛选。开启「按项目分组」后，侧栏按项目显示可折叠的文件夹。此设置也会改变本地会话的显示方式。

在 **按项目分组** 下，每个 WAgent 工作组默认显示为一个项目。收起项目会隐藏组内全部对话，标题旁显示隐藏的对话数，当前对话仍在右侧打开。组内对话用小字显示工作目录名，悬停可查看完整路径。例如，工作组「开发」可以同时包含在 `frontend` 和 `backend` 中进行的对话。没有工作组信息的旧会话仍按目录归类。置顶或关闭分组后，对话会显示「工作组 / 目录」。

在 **设置 → 外观 → 侧栏会话行** 自定义布局时，保留 **Project name** 即可看到目录名。如果第一行放标题、第二行放目录，第三行只剩靠右的模型图标，分组视图会把图标移到目录行右侧，即使选了「同高」也会合并。第三行还有分支、终端或 PR 等信息时会保留。置顶会话仍按原布局显示。

点击工作组右侧的加号，新会话会预填该组和组内最近活跃的未归档会话所在的目录，创建前可以改选。旧会话只有组名且同名工作组有多个时，请先在下拉列表中按 ID 选定工作组。

**创建项目**　点击侧栏搜索框旁的文件夹图标，选择「整理项目」。输入名称即可创建，也可以选父项目、图标和默认工作区。点击「完成」后自动开启按项目分组并清除筛选。每个项目都能同时放会话、终端工作区和子项目。移除自建项目时，其子项回到上一级。

**新建会话**　点项目旁的「＋」，或按 ⌘N 选择项目，再选运行机器与工作目录。选 WAgent 后点「继续」可选工作组和远程目录。一个项目可包含多个目录，同一个目录也可用于多个项目。例如，在同一个仓库里做开发和评测，可以分别从「开发」和「评测」新建会话。每条会话只放在一个项目下，选择「无项目」则留在顶层。

在本机新建会话时，点「工作目录」旁的「浏览…」可以选择已有文件夹，也能在系统窗口里新建文件夹。选择「输入或新建文件夹…」可直接填写绝对路径或 `~/` 开头的路径。点「创建」时会补齐缺失的目录。工作目录决定 Agent 在哪里读写文件，侧栏项目决定会话显示在哪里。

选「自动目录」时，首次发消息才会在下方显示的位置创建独立的会话文件夹。关闭或删除会话后，磁盘上的文件仍会保留。需要使用已有仓库的代码和 Git 功能时，直接选择仓库目录。

**调整归属**　拖动会话、终端卡片或项目到项目标题上。悬停可展开，拖到行间可排序，拖到「顶层」可移出。按住 ⌘ 点击会话可多选后一起拖动。也可以右键会话选择「移至项目…」。移动后可点「撤销」。筛选父项目时会包含子项目。置顶、稍后处理和已完成的会话仍保留在各自分区。

**目录和数据**　侧栏布局保存在当前客户端。移动不会改动文件、工作目录、远端工作组或运行中的任务。需要改变本机会话下一轮的执行位置时，请在会话空闲时选择「更改工作目录…」。升级后原文件夹会转为项目，之前选择合并显示的会话仍然混排，其余项目保留父子层级。

### 归档 WAgent 对话

右键点击对话，选择 **归档**。这会更新 Companion 的归档状态，其他连接同一会话的客户端也会看到变化。归档保留历史，不会停止正在运行的任务。在 **WAgent → 已归档的对话** 或设置的归档页中，选择「所有」范围，在 WAgent 分区点击取消归档。需要连接到支持会话元数据接口的 Companion。只想在本机收起对话时，可以使用 **Settle**。

### 终端工作区

点侧栏搜索框旁带加号的终端图标新建工作区，在标签栏点加号添加 tmux 标签或普通 Shell。工作区和对话一起显示，每个工作区只占一行。有多个标签时，名称右侧显示数量，悬停可查看标签列表，圆点标出当前标签。也可在命令面板搜索 `tmux` 返回工作区。每张卡片记住上次选中的标签，收起侧栏后也可在终端标题栏切换。已有标签会保留在默认工作区中。工作区名称和分组只保存在当前客户端，按连接环境区分。

- 在「所有项目」下，拖动终端卡片到对话上半部或下半部，放在对话之前或之后。拖到会话组或项目标题上可放入组内，按项目分组时拖到「顶层」可移出。平铺和按项目分组两种视图分别记住位置。
- 左右拖动同一工作区内的标签可换序，已连接的 tmux 和 Shell 会继续运行。
- 点铅笔可改名，不会改变 tmux 会话名。空工作区可从改名弹窗移除。
- 未归入标签的会话显示在「可用会话」里。点击后会加入当前工作区。搜索已打开的会话会回到它所属的工作区。
- 关闭 tmux 标签只会分离连接，后台进程继续运行。要停止任务，使用「结束 tmux 会话」并确认。普通 Shell 关闭时会结束进程。

### WAgent 会话详情和远端文件

点击会话右上角的详情按钮，可查看工作目录、模型、运行状态和远端返回的额度或上下文。拖动项目可排序，点「…」调整显示项目。启用的项目和排序与本地详情共用。远端没有提供的本机负载、Git 操作和脚本不会显示。

在详情卡片、WAgent 菜单或命令面板选择「打开文件阅读器」，也可以按 **⌘O**。阅读器从远端项目目录开始，只读浏览 UTF-8 文本，支持 Markdown、JSON、JSONL、YAML 和代码。大文件按页读取。目录和内容由当前登录的 Companion 返回，需支持 `file-explorer-v1`。不会尝试打开 Mac 上的同名路径。远端文件访问权限由 Companion 和运行它的账号决定。

### WAgent 图片

在输入框点回形针、粘贴截图或从 Finder 拖入图片。支持 PNG、JPEG、GIF 和 WebP，可预览、移除和单独发送图片。每条最多 8 张，Codex 合计不超过 40 MB。其他原生会话需要 Companion 声明图片能力，合计不超过 5 MB，等当前轮次结束后发送。临时对话不支持附件。上传失败会保留草稿。发送结果不明确时请先检查对话，以免重复发送。

右上角的临时对话和详情按钮可以直接使用。点 WAgent 标志可打开文件阅读器、归档列表、网页版或刷新。按项目分组后，工作组标题保留来源标识，会话的目录名显示为小字，悬停可查看路径。

### 笔记和待办

点击侧栏底部的笔记本图标打开面板，拖动面板左边缘调整宽度，双击边缘恢复默认宽度。点展开按钮进入笔记工作区，收起后可以和对话并排编辑。全屏时，点右上角的「×」或按 Esc 关闭笔记。重新打开会回到分屏，并保留上次选中的笔记。按 **⌘⇧Y** 可快速新建笔记，从聊天中选取文字时会带上来源。在终端里也可以选中输出，右键保存到笔记。

- 笔记使用独立目录，旧笔记默认归入收件箱。可以创建子文件夹、拖动整理、全文搜索、置顶和查看最近编辑。空文件夹可以删除。
- 光标离开当前行或表格、代码等区块后，正文会自动渲染。公式沿用设置中的数学渲染开关。点「…」切换 Markdown 源码，也可以关联多个会话。关联不会发送内容，点链接旁的 × 可解除关联。
- 在正文写 `- [ ] 跑一次回归测试`，即可在原文或「待办」里勾选。点击任务标题可回到原文。可设置到期时间和每日、每周重复。「今天」也包含逾期任务。提醒只在客户端运行时触发，系统通知还需要授权。
- 「添加到聊天」把整篇笔记或单项待办放进本地或 WAgent 会话的草稿，检查后自行发送。关联会话的进度仅供参考，任务由你勾选完成。

桌面端在当前配置的 `notes/` 目录下保存 Markdown 文件，可从笔记的「…」菜单选择「在文件夹中显示」。文件名包含稳定的笔记 ID。外部编辑请保留文件名、位置和 UTF-8 编码，在应用关闭时修改，重新启动后载入。应用运行时遇到外部修改会暂停该文件的同步，请先导出应用里的修改再比对两份内容。文件只包含标题、正文和勾选状态。提醒、置顶和会话链接保存在应用本地数据中。浏览器端使用站点本地存储，笔记不跨设备同步，清理数据前请备份。

### 临时对话

在支持的共享会话右上角点「临时对话」，或输入 `/btw 问题`（也支持 `/side`）按回车，在弹窗确认发送。主会话运行中也能提问。若提示无法确认，点「核对状态」查询原请求，避免重复发送。

- **Codex** 从当前上下文开一个独立分支。可继续追问、单独审批。左上角返回主对话后，可以从「临时对话」再次打开分支。「结束临时对话」会停止并归档分支，取消排队的输入，保留历史。两个对话可修改同一份文件。
- **Claude** 需要后台支持 `claude-side-question`。可以在面板中发送文字提问、查看回答或取消等待。
- 没有入口时，请确认所用智能体和共享后台支持此功能。客户端不会把 `/btw` 或 `/side` 指令发到主对话。

## 本地开发

### 获取源码

默认分支 `main` 保留上游代码。运行本项目请用 `feature/ssh-wagent`。下列目录布局让打包缓存、安装包和密钥都留在 Git 仓库外。后面的命令都在 `t3code` 根目录执行。

```sh
git clone --branch feature/ssh-wagent https://github.com/ycycse/t3code.git t3-wagent/outputs/t3code
cd t3-wagent/outputs/t3code
git branch --show-current
```

已有普通克隆可执行 `git fetch origin` 和 `git switch feature/ssh-wagent`。如果只克隆了 `main`，可以用上面的命令另建目录。要复现某次公开构建，请检出对应的 `wagent-build-<构建号>` 标签。

### 安装依赖并启动

准备 Git、Xcode 命令行工具（可运行 `xcode-select --install`）和 [项目指定的 Node.js 与 pnpm](../../package.json)。当前分支使用 Node.js `26.14.0` 和 pnpm `12.26.0`。安装 tmux 后才能接入已有 tmux 会话。开发运行无需安装上游桌面应用。

只开发桌面端时可用以下命令。它会安装桌面、网页、服务端、脚本和提交检查所需的工作区包。需要移动端、官网或全仓检查时，按 [上游开发说明](00_development.md) 用 `vp i` 安装完整工作区。

```sh
node --version
pnpm --version
pnpm --filter @t3tools/monorepo --filter @t3tools/scripts... \
  --filter @t3tools/oxlint-plugin-t3code... \
  --filter @t3tools/desktop... --filter @t3tools/web... --filter t3... \
  install --frozen-lockfile

export PATH="$PWD/node_modules/.bin:$PATH"
vp run --filter @t3tools/desktop ensure:electron
```

在独立目录启动开发版。保留 `dev_data` 的值可以复用这次的测试数据。新开终端后，如果没有全局安装 `vp`，请再次执行上面的 `export PATH`。

```sh
dev_data="$(mktemp -d)"
T3CODE_DESKTOP_PROFILE_ROOT="$dev_data/desktop" \
  vp run dev:desktop --home-dir "$dev_data/local" --no-seed
```

看到 Electron 窗口和侧栏的紫色入口即可检查登录页。使用测试账号验证远端功能，按 **Ctrl+C** 停止开发进程。仅运行 `vp run dev` 会启动浏览器版，无法验证桌面登录、IPC 和更新。不要把开发目录指向正式数据，也不要手工设置 `VITE_HTTP_URL` 或 `VITE_WS_URL`。

### 源码入口与测试

| 想改的行为                           | 源码入口                                                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 登录、服务地址校验、远端请求和事件流 | [桌面客户端](../../apps/desktop/src/wagent/client.ts) · [IPC](../../apps/desktop/src/ipc/methods/wagent.ts)                                       |
| 请求与响应格式、审批                 | [共享契约](../../packages/contracts/src/wagent.ts) · [审批契约](../../packages/contracts/src/wagentApprovals.ts)                                  |
| 会话列表、消息、模型、追问和草稿     | [界面组件](../../apps/web/src/components/wagent) · [会话状态](../../apps/web/src/components/wagent/store.ts)                                      |
| 终端引用、文件预览                   | [终端工作区](../../apps/web/src/components/terminal/TerminalWorkspace.tsx) · [文件预览](../../apps/web/src/components/files/FilePreviewPanel.tsx) |
| 打包、签名、下载和安装               | [Mac 打包脚本](../../scripts/build-wagent-mac.mjs) · [更新器](../../apps/desktop/src/wagent/updates.ts)                                           |

下列测试使用模拟服务或本地数据，不需要真实 WAgent 账号。首次运行浏览器测试要下载 Chromium。

```sh
node apps/web/node_modules/playwright/cli.js install --only-shell chromium
vp test run apps/desktop/src/wagent/client.test.ts \
  apps/desktop/src/wagent/updates.test.ts \
  apps/web/src/components/wagent/WagentPage.browser.test.tsx \
  apps/web/src/components/terminal/TerminalQuoteDialog.browser.test.tsx \
  apps/web/src/components/files/FilePreviewPanel.test.ts
```

推送前执行 `vp run check:changed origin/feature/ssh-wagent`。这里的 `origin` 指你克隆的 WAgent 仓库。若只安装了桌面依赖，全仓检查提示缺少 Astro 或移动端模块时，先安装完整工作区。

## 本地试装

[打包脚本](../../scripts/build-wagent-mac.mjs) 目前只支持 Apple 芯片 Mac。它复用 `/Applications/T3 Code (Beta).app` 中的生产依赖和原生辅助工具，因此需要匹配的上游 `0.1.16` 版本及相同的 Electron 框架版本。桌面主进程、前端和服务端由当前源码构建。没有匹配的上游应用时，仍可用前面的开发命令运行。

```sh
vp run build:desktop
staged="$(node scripts/build-wagent-mac.mjs 1 --stage-only)"
app="${staged#Staged: }"
printf '%s\n' "$app"
codesign --verify --deep --strict "$app"
T3_WAGENT_DATA_DIR="$(mktemp -d)" "$app/Contents/MacOS/T3 WAgent"
```

`1` 是本次试装用的编号。`--stage-only` 会在 `../../work/packaging/stage-*/` 生成独立应用，不读取发布私钥，也不会生成 DMG 或改写更新清单。上面的启动命令使用临时配置，退出后可以删除自己创建的试装目录。

### 常见问题

| 现象                                                                 | 排查方法                                                                                                          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 没有紫色图标                                                         | 用 `git branch --show-current` 核对分支，确认运行的是 Electron 桌面端。浏览器版没有桌面登录入口。                 |
| 登录页提示地址不正确                                                 | 从浏览器地址中去掉会话路径和查询参数，只保留协议、主机和可选端口。                                                |
| `The local dependency source must match this checkout and Electron.` | 核对上游应用版本，再运行 `vp run --filter @t3tools/desktop ensure:electron`。找不到匹配的上游包时可继续用开发版。 |
| 报错找不到 `release-key.pem`                                         | 仅在本机体验请加 `--stage-only`。正式发布请在保管对应私钥的签名机上执行。                                         |

## 发布更新

只有持有当前渠道签名密钥的维护者才能给已有用户发布更新。首次发布时，按[授权步骤](wagent-releases.md#one-time-github-setup)创建仅限 `ycycse/t3code` 的 GitHub 细粒度令牌，授予 **Contents → Read and write**，用 `--login` 保存到 macOS 钥匙串。之后直接使用 API 发布，令牌过期或撤销后再配置。

1. 核对目标仓库、分支与提交，完成测试和试装，推送到 `feature/ssh-wagent`。选一个高于**所有已分发构建**的正整数，包括未公开的本地构建。应用版本号与更新用的构建号相互独立。
2. 在签名机运行 `vp run build:desktop`，再运行 `node scripts/build-wagent-mac.mjs "$build"`。不加 `--stage-only` 时会立即改写本地 `latest.json`，不会自动发布到 GitHub。
3. 验证安装包，在仓库外写好发布说明，运行 `node scripts/publish-wagent-mac.mjs "$build" "../wagent-build-$build.md"`。脚本核对签名、构建提交和分支，创建标签与草稿，上传 DMG 和更新清单。两份文件的大小和 SHA-256 均匹配后才会公开为 **Latest**。断线后用原命令重试，已上传且校验通过的文件会跳过。
4. 用 `node scripts/publish-wagent-mac.mjs --verify "$build"` 可单独复查公开版本。在旧版本的独立副本中验证 **检查更新**。发现问题时用更高的构建号修复，保留已发布的标签和文件。

## 独立发行

如果你维护自己的 fork，请先确定独立的发布仓库、产品标识和数据目录。更新器和[发布脚本](../../scripts/publish-wagent-mac.mjs)里的仓库地址与打包脚本里的公钥都是固定值。只修改 Git remote 不会改变客户端检查更新的地址。

- 在自己的签名机生成 Ed25519 密钥对，仅将公钥写入打包脚本。私钥保存在仓库外的 `../../work/packaging/release-key.pem`，限制读取权限并单独备份。请勿把私钥、真实服务地址、登录信息、用户数据或整个打包目录放进提交或发布附件。
- 同步修改 [更新器](../../apps/desktop/src/wagent/updates.ts) 的 `releases` 和[对应测试](../../apps/desktop/src/wagent/updates.test.ts)中的地址。修改包名、签名消息前缀或应用标识时，打包端和验证端必须一起改。检查 [上游商标与分发说明](../../TRADEMARK.md)。
- 发布脚本只支持已有正式版本的更新，首次发行请手动上传两个附件。使用新密钥的首个版本需要用户手动安装。旧渠道只信任原公钥，无法通过更换 GitHub 地址迁移信任关系。

### 首次生成自己的发布密钥

仅在创建独立渠道时执行一次。下面的命令用 Node.js 生成密钥，私钥已存在时会停止。它只在终端打印公钥。维护已有渠道时应使用原密钥，**不要重新生成**。

```sh
node --input-type=module <<'NODE'
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const dir = "../../work/packaging";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const pair = generateKeyPairSync("ed25519");
const key = pair.privateKey.export({ format: "pem", type: "pkcs8" });
writeFileSync(dir + "/release-key.pem", key, { mode: 0o600, flag: "wx" });
console.log(pair.publicKey.export({ format: "pem", type: "spki" }));
NODE
```

将输出中从 `-----BEGIN PUBLIC KEY-----` 到 `-----END PUBLIC KEY-----` 的部分替换到 [打包脚本](../../scripts/build-wagent-mac.mjs) 的 `publicKey`，保留 PEM 末尾的一个换行。把同一份公钥另存为可信的 `.pem` 文件，首次发布时可用它进行[签名校验](wagent-releases.md#3-verify-both-files-before-uploading)。
