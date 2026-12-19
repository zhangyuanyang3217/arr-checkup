// Message catalog. Every finding carries a rule id + params; the text lives
// here so the same analysis can be rendered in English or Chinese.

export function format(template, params = {}) {
  return String(template).replace(/\{(\w+)\}/g, (_, k) =>
    params[k] === undefined ? `{${k}}` : String(params[k]),
  );
}

export function pickLang(explicit, env = process.env) {
  if (explicit === "en" || explicit === "zh") return explicit;
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
  return /^zh/i.test(locale) ? "zh" : "en";
}

export const messages = {
  en: {
    title: "arr-checkup — Sonarr/Radarr import & hardlink health check",
    checking: "Checking {file}",
    apiNote: "Also queried (read-only): {apps}",
    summary: "{errors} error(s), {warnings} warning(s), {infos} tip(s) across {services} service(s)",
    allGood: "No problems found. Imports and hardlinks should just work. 🎉",
    fixLabel: "Fix",
    suggestionMapping: "Copy-paste Remote Path Mapping ({app} → Settings → Download Clients → Remote Path Mappings):",
    suggestionRemove: "Delete this mapping: \"{remotePath}\" → \"{localPath}\"",
    suggestionMount: "Copy-paste volume for \"{service}\":",
    layoutTitle: "Layout score: {score}/100 ({grade})",
    currentLayout: "Your layout now:",
    idealLayout: "Ideal TRaSH layout:",
    idealLines: [
      "  one host folder, e.g. ./data, mounted as /data in EVERY container",
      "  /data/torrents (or /data/usenet)  ← download client saves here",
      "  /data/media/tv, /data/media/movies  ← Sonarr/Radarr root folders",
      "  same container paths everywhere → no Remote Path Mapping needed",
      "  same PUID/PGID everywhere, /config persisted per service",
    ],
    criteria: {
      "aligned-paths": "download paths aligned across containers",
      "single-mount": "one data mount per *arr (hardlinks possible)",
      "config-mounted": "/config persisted",
      "puid-consistent": "PUID/PGID consistent",
      "download-client": "download client present to cross-check",
    },
    severity: { error: "ERROR", warning: "WARN", info: "TIP" },
    fileNotFound:
      "No Compose file found in {dir}. Looked for compose.yaml, compose.yml, docker-compose.yaml, docker-compose.yml.",
    usage: `Usage: arr-checkup [path] [options]

  path              Compose file, or a directory containing one (default: current directory)

Options:
  --json            Machine-readable JSON output (for CI)
  --lang <en|zh>    Report language (default: system language)
  --config <path>   JSON config with API URLs/keys (default: ./arr-checkup.json if present)
  --no-api          Skip API checks even if URLs/keys are configured
  --no-fs-check     Skip checking whether host paths exist / share a filesystem
  --explain         Show your current layout, the ideal TRaSH layout, and a layout score
  --strict          Exit non-zero on warnings too, not just errors
  --no-color        Disable colored output
  -h, --help        Show this help
  -v, --version     Show version

API access (optional, read-only GET requests only) via environment variables:
  ARR_CHECKUP_SONARR_URL / ARR_CHECKUP_SONARR_API_KEY
  ARR_CHECKUP_RADARR_URL / ARR_CHECKUP_RADARR_API_KEY
  ARR_CHECKUP_QBITTORRENT_URL / ARR_CHECKUP_QBITTORRENT_USERNAME / ARR_CHECKUP_QBITTORRENT_PASSWORD
  ARR_CHECKUP_SABNZBD_URL / ARR_CHECKUP_SABNZBD_API_KEY
Keys are never printed and never leave your machine except to your own apps.

Exit codes: 0 = no errors, 1 = errors found (or warnings with --strict), 2 = could not run.
Read-only: arr-checkup never modifies your files or your app configuration.`,
    rules: {
      "no-arr-services": [
        "No Sonarr/Radarr/Lidarr/Readarr or download-client service found in this Compose file — there is nothing to check.",
        "Point arr-checkup at the Compose file that runs your *arr stack, or check that image names contain e.g. \"sonarr\" / \"qbittorrent\".",
      ],
      "no-download-client": [
        "\"{service}\" is here but no download client (qBittorrent, Transmission, SABnzbd, …) is in this Compose file, so download paths can't be cross-checked.",
        "If the download client runs elsewhere, that's fine — use the API checks (see --help) so its paths can be verified, and make sure the download folder is mounted into \"{service}\" at the same container path.",
      ],
      "separate-mounts-hardlink": [
        "\"{service}\" mounts downloads and library as separate volumes ({mounts}). Hardlinks cannot cross mount points inside a container, so every import becomes a full copy — double disk space, slow imports, and seeding breaks if you delete the copy.",
        "Use ONE mount for everything, TRaSH-Guides style: e.g. \"./data:/data\" with /data/torrents and /data/media inside it, in every container.",
      ],
      "download-path-invisible": [
        "The download client saves to \"{downloadPath}\" (in its container), but \"{service}\" has no mount covering that path — it literally cannot see the finished downloads, so imports will fail with \"path does not exist\".",
        "Mount the same host folder into \"{service}\" at the identical container path \"{downloadPath}\", or add a Remote Path Mapping in {service} Settings → Download Clients.",
      ],
      "path-mismatch": [
        "The same host folder \"{hostPath}\" is \"{downloadPath}\" in the download client but \"{arrPath}\" in \"{service}\". {service} will look for finished downloads at the download client's path and not find them.",
        "Best: use the identical container path in both containers. Otherwise add a Remote Path Mapping: host = download client, remote \"{downloadPath}\" → local \"{arrPath}\".",
      ],
      "cross-filesystem": [
        "Downloads (\"{downloadHost}\") and library (\"{mediaHost}\") are on different filesystems on this machine. Hardlinks are impossible across filesystems, so imports copy the whole file and use double the space.",
        "Put downloads and media on the same filesystem/pool, ideally under one parent folder mounted once as /data.",
      ],
      "host-path-missing": [
        "\"{service}\" mounts \"{hostPath}\", which does not exist on this machine. Docker will silently create it as an empty root-owned folder — a classic cause of \"my downloads/library vanished\" and permission errors.",
        "Create the folder first (mkdir -p \"{hostPath}\") or fix the path if it's a typo / from another machine. Use --no-fs-check if you run this somewhere the NAS paths don't exist.",
      ],
      "puid-mismatch": [
        "PUID/PGID differ across the stack: {detail}. Files created by one container may be unreadable/unwritable by another, which shows up as import permission errors.",
        "Set the same PUID and PGID on every *arr and download-client service (the user that owns your media folders).",
      ],
      "puid-missing": [
        "\"{service}\" has no PUID/PGID set, so it probably runs as root and will create root-owned files your other containers (and you) can't manage.",
        "Add environment PUID/PGID matching the owner of your media folders, the same values as the rest of the stack.",
      ],
      "config-not-mounted": [
        "\"{service}\" has no /config mount, so its database and settings live inside the container and vanish on the next image update.",
        "Add a volume like \"./config/{service}:/config\".",
      ],
      "root-folder-not-mounted": [
        "{app}'s root folder \"{path}\" is not under any volume mounted into \"{service}\" ({mounts}) — {app} is writing to a path that only exists inside the container.",
        "Mount your media folder into the container and set the root folder to a path under that mount (e.g. /data/media).",
      ],
      "remote-mapping-unneeded": [
        "{app} has a Remote Path Mapping \"{remote}\" → \"{local}\", but your Compose mounts already use identical paths in both containers. Unneeded mappings are a classic source of \"worked yesterday\" import failures.",
        "Remove the mapping in {app} Settings → Download Clients and test an import; identical paths need no translation.",
      ],
      "remote-mapping-local-not-mounted": [
        "{app}'s Remote Path Mapping points to local path \"{local}\", which is not under any volume mounted into \"{service}\" — translated paths will still not exist.",
        "Fix the mapping's local path to the container path where the download folder is actually mounted, or add that mount.",
      ],
      "remote-mapping-missing": [
        "{app} has no Remote Path Mapping, but the download client reports paths under \"{downloadPath}\" while \"{service}\" sees that folder as \"{arrPath}\" — imports will fail to find files.",
        "Either align the container paths in Compose (preferred) or add a Remote Path Mapping \"{downloadPath}\" → \"{arrPath}\" in {app}.",
      ],
      "category-missing": [
        "{app} sends downloads to qBittorrent category \"{category}\", but qBittorrent has no such category — downloads land in the default save path, which may not be where {app} looks.",
        "Create the category \"{category}\" in qBittorrent with a save path under the shared download folder, or change the category in {app}'s download-client settings.",
      ],
      "category-path-outside": [
        "qBittorrent category \"{category}\" saves to \"{savePath}\", which is outside the download folder visible to \"{service}\" — {app} won't see those finished downloads.",
        "Point the category's save path under the shared mount (e.g. /data/torrents/{category}).",
      ],
      "sabnzbd-complete-dir-outside": [
        "SABnzbd's completed-download folder is \"{path}\", but \"{service}\" has no mount covering that path — {service} cannot see finished Usenet downloads, so imports will fail.",
        "Mount the same host folder into \"{service}\" at the identical container path, or add the Remote Path Mapping below.",
      ],
      "sabnzbd-category-missing": [
        "{app} sends downloads to SABnzbd category \"{category}\", but SABnzbd has no such category — downloads land in the default completed folder, which may not be where {app} looks.",
        "Create the category \"{category}\" in SABnzbd (Config → Categories) with a folder under the shared download mount, or change the category in {app}'s download-client settings.",
      ],
      "sabnzbd-category-path-outside": [
        "SABnzbd category \"{category}\" completes into \"{savePath}\", which is outside every volume mounted into \"{service}\" — {app} won't see those finished downloads.",
        "Point the category folder under the shared mount (e.g. /data/usenet/{category}).",
      ],
      "api-unreachable": [
        "Could not reach the {app} API at {url} ({detail}). API checks for {app} were skipped; Compose-only checks still ran.",
        "Check the URL/port and that the app is running. Your API key was not printed anywhere.",
      ],
      "api-unauthorized": [
        "The {app} API at {url} rejected the request (HTTP {status}) — the API key is probably wrong or missing.",
        "Copy the key from {app} Settings → General → API Key into the environment variable / config file. It is never printed by arr-checkup.",
      ],
      "single-mount-ok": [
        "\"{service}\" uses a single data mount ({mount}) — that's the TRaSH-Guides layout, so hardlinks and atomic moves can work.",
        "Nothing to do. Keep downloads and media under this one mount.",
      ],
    },
  },
  zh: {
    title: "arr-checkup — Sonarr/Radarr 导入与硬链接体检",
    checking: "正在检查 {file}",
    apiNote: "同时只读查询了：{apps}",
    summary: "{services} 个服务中共 {errors} 个错误、{warnings} 个警告、{infos} 个提示",
    allGood: "没发现问题，导入和硬链接应该都能正常工作。🎉",
    fixLabel: "修复",
    suggestionMapping: "可直接照抄的远程路径映射（{app} → 设置 → 下载客户端 → 远程路径映射）：",
    suggestionRemove: "删掉这条映射：「{remotePath}」→「{localPath}」",
    suggestionMount: "可直接照抄的「{service}」volumes 一行：",
    layoutTitle: "布局评分：{score}/100（{grade}）",
    currentLayout: "你现在的布局：",
    idealLayout: "理想 TRaSH 布局：",
    idealLines: [
      "  一个宿主机目录（例如 ./data），在每个容器里都挂成 /data",
      "  /data/torrents（或 /data/usenet）← 下载器存到这里",
      "  /data/media/tv、/data/media/movies ← Sonarr/Radarr 根目录",
      "  所有容器路径一致 → 不需要远程路径映射",
      "  PUID/PGID 全家桶一致，每个服务 /config 都持久化",
    ],
    criteria: {
      "aligned-paths": "下载路径在各容器间对齐",
      "single-mount": "每个 *arr 单一数据挂载（硬链接可行）",
      "config-mounted": "/config 已持久化",
      "puid-consistent": "PUID/PGID 一致",
      "download-client": "有下载器可交叉核对",
    },
    severity: { error: "错误", warning: "警告", info: "提示" },
    fileNotFound:
      "在 {dir} 没找到 Compose 文件。已查找 compose.yaml、compose.yml、docker-compose.yaml、docker-compose.yml。",
    usage: `用法：arr-checkup [路径] [选项]

  路径              Compose 文件，或包含它的目录（默认：当前目录）

选项：
  --json            输出 JSON（适合 CI）
  --lang <en|zh>    报告语言（默认：跟随系统语言）
  --config <路径>   含 API 地址/密钥的 JSON 配置（默认：./arr-checkup.json，如存在）
  --no-api          即使配置了 API 也不做 API 检查
  --no-fs-check     跳过宿主机路径存在性/同文件系统检查
  --explain         显示当前布局、理想 TRaSH 布局对照和布局评分
  --strict          有警告时也以非零码退出
  --no-color        关闭颜色
  -h, --help        显示帮助
  -v, --version     显示版本

API 访问（可选，只发只读 GET 请求）通过环境变量配置：
  ARR_CHECKUP_SONARR_URL / ARR_CHECKUP_SONARR_API_KEY
  ARR_CHECKUP_RADARR_URL / ARR_CHECKUP_RADARR_API_KEY
  ARR_CHECKUP_QBITTORRENT_URL / ARR_CHECKUP_QBITTORRENT_USERNAME / ARR_CHECKUP_QBITTORRENT_PASSWORD
  ARR_CHECKUP_SABNZBD_URL / ARR_CHECKUP_SABNZBD_API_KEY
密钥绝不会被打印，也只会发往你自己的应用。

退出码：0 = 无错误，1 = 有错误（或 --strict 时有警告），2 = 无法运行。
只读：arr-checkup 绝不修改你的文件或应用配置。`,
    rules: {
      "no-arr-services": [
        "这个 Compose 文件里没找到 Sonarr/Radarr/Lidarr/Readarr 或下载器服务，没什么可查的。",
        "把 arr-checkup 指向运行 *arr 全家桶的 Compose 文件，或确认镜像名里包含 sonarr / qbittorrent 之类字样。",
      ],
      "no-download-client": [
        "有「{service}」但这个 Compose 文件里没有下载器（qBittorrent、Transmission、SABnzbd 等），无法交叉核对下载路径。",
        "下载器在别处运行也没关系——用 API 检查（见 --help）核对它的路径，并确保下载目录以相同的容器路径挂载进「{service}」。",
      ],
      "separate-mounts-hardlink": [
        "「{service}」把下载目录和媒体库挂成了分开的卷（{mounts}）。硬链接无法跨越容器内的挂载点，所以每次导入都会变成完整复制——占双倍空间、导入慢，删掉副本还会断种。",
        "改成一个挂载装下所有东西（TRaSH Guides 式）：例如 \"./data:/data\"，里面分 /data/torrents 和 /data/media，每个容器都这样挂。",
      ],
      "download-path-invisible": [
        "下载器把文件存到它容器里的「{downloadPath}」，但「{service}」没有任何挂载覆盖这个路径——它根本看不见下好的文件，导入会报「路径不存在」。",
        "把同一个宿主机目录以完全相同的容器路径「{downloadPath}」挂进「{service}」，或在 {service} 设置 → 下载客户端 里添加远程路径映射（Remote Path Mapping）。",
      ],
      "path-mismatch": [
        "同一个宿主机目录「{hostPath}」在下载器里是「{downloadPath}」，在「{service}」里却是「{arrPath}」。{service} 会按下载器报告的路径找文件，自然找不到。",
        "最好两个容器用完全相同的容器路径；否则添加远程路径映射：远程「{downloadPath}」→ 本地「{arrPath}」。",
      ],
      "cross-filesystem": [
        "下载目录（「{downloadHost}」）和媒体库（「{mediaHost}」）在这台机器上位于不同文件系统。硬链接无法跨文件系统，导入会整文件复制、占双倍空间。",
        "把下载和媒体放到同一文件系统/存储池，最好放在同一个父目录下、只挂载一次为 /data。",
      ],
      "host-path-missing": [
        "「{service}」挂载的「{hostPath}」在这台机器上不存在。Docker 会悄悄把它建成 root 属主的空目录——这是「下载/媒体库消失」和权限报错的经典原因。",
        "先建好目录（mkdir -p \"{hostPath}\"），或修正写错/从别的机器抄来的路径。若你在 NAS 路径不存在的机器上运行，加 --no-fs-check。",
      ],
      "puid-mismatch": [
        "全家桶的 PUID/PGID 不一致：{detail}。一个容器创建的文件可能另一个容器读不了/写不了，表现为导入权限错误。",
        "给每个 *arr 和下载器服务设置相同的 PUID/PGID（即媒体目录属主那个用户）。",
      ],
      "puid-missing": [
        "「{service}」没设置 PUID/PGID，多半以 root 运行，会创建 root 属主的文件，其他容器和你自己都不好管理。",
        "加上与媒体目录属主一致、且与全家桶相同的 PUID/PGID 环境变量。",
      ],
      "config-not-mounted": [
        "「{service}」没有 /config 挂载，它的数据库和设置只存在容器里，下次更新镜像就没了。",
        "加上类似 \"./config/{service}:/config\" 的卷。",
      ],
      "root-folder-not-mounted": [
        "{app} 的根目录（Root Folder）「{path}」不在挂载进「{service}」的任何卷之下（{mounts}）——{app} 在往一个只存在于容器内部的路径写文件。",
        "把媒体目录挂进容器，并把根目录设到该挂载下的路径（例如 /data/media）。",
      ],
      "remote-mapping-unneeded": [
        "{app} 有一条远程路径映射「{remote}」→「{local}」，但你的 Compose 里两个容器用的已经是相同路径。多余的映射是「昨天还好好的」式导入失败的经典来源。",
        "在 {app} 设置 → 下载客户端 里删掉这条映射再测一次导入；路径相同就不需要翻译。",
      ],
      "remote-mapping-local-not-mounted": [
        "{app} 的远程路径映射指向本地路径「{local}」，但它不在挂载进「{service}」的任何卷之下——翻译完的路径依然不存在。",
        "把映射的本地路径改成下载目录实际挂载的容器路径，或补上那个挂载。",
      ],
      "remote-mapping-missing": [
        "{app} 没有远程路径映射，但下载器报告的路径在「{downloadPath}」下，而「{service}」看到这个目录的路径是「{arrPath}」——导入会找不到文件。",
        "要么在 Compose 里对齐两个容器的路径（推荐），要么在 {app} 里添加远程路径映射「{downloadPath}」→「{arrPath}」。",
      ],
      "category-missing": [
        "{app} 把下载发到 qBittorrent 的分类「{category}」，但 qBittorrent 里没有这个分类——文件会落到默认保存路径，可能不是 {app} 找文件的地方。",
        "在 qBittorrent 里创建分类「{category}」并把保存路径设到共享下载目录下，或改 {app} 下载客户端设置里的分类名。",
      ],
      "category-path-outside": [
        "qBittorrent 分类「{category}」保存到「{savePath}」，它在「{service}」能看到的下载目录之外——{app} 看不见这些下好的文件。",
        "把分类保存路径指向共享挂载之下（例如 /data/torrents/{category}）。",
      ],
      "sabnzbd-complete-dir-outside": [
        "SABnzbd 的完成下载目录是「{path}」，但「{service}」没有任何挂载覆盖这个路径——{service} 看不见下好的 Usenet 文件，导入会失败。",
        "把同一个宿主机目录以完全相同的容器路径挂进「{service}」，或添加下面这条远程路径映射。",
      ],
      "sabnzbd-category-missing": [
        "{app} 把下载发到 SABnzbd 的分类「{category}」，但 SABnzbd 里没有这个分类——文件会落到默认完成目录，可能不是 {app} 找文件的地方。",
        "在 SABnzbd（配置 → 分类）里创建分类「{category}」并把目录设到共享下载挂载下，或改 {app} 下载客户端设置里的分类名。",
      ],
      "sabnzbd-category-path-outside": [
        "SABnzbd 分类「{category}」完成到「{savePath}」，它在挂载进「{service}」的任何卷之外——{app} 看不见这些下好的文件。",
        "把分类目录指向共享挂载之下（例如 /data/usenet/{category}）。",
      ],
      "api-unreachable": [
        "连不上 {url} 的 {app} API（{detail}）。已跳过 {app} 的 API 检查，Compose 静态检查照常完成。",
        "检查地址/端口和应用是否在运行。你的 API 密钥没有被打印到任何地方。",
      ],
      "api-unauthorized": [
        "{url} 的 {app} API 拒绝了请求（HTTP {status}）——API 密钥多半填错或没填。",
        "从 {app} 设置 → 通用 → API 密钥 复制到环境变量/配置文件里。arr-checkup 绝不会打印它。",
      ],
      "single-mount-ok": [
        "「{service}」使用单一数据挂载（{mount}）——这是 TRaSH Guides 推荐布局，硬链接和原子移动都能工作。",
        "无需处理。保持下载和媒体都在这一个挂载之下。",
      ],
    },
  },
};
