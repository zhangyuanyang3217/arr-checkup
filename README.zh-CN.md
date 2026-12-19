# 🩺 arr-checkup

[![npm](https://img.shields.io/npm/v/arr-checkup.svg)](https://www.npmjs.com/package/arr-checkup)
[![test](https://github.com/zhangyuanyang3217/arr-checkup/actions/workflows/test.yml/badge.svg)](https://github.com/zhangyuanyang3217/arr-checkup/actions/workflows/test.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**给你的 Sonarr/Radarr 全家桶做个体检。** 它读取你的 `docker-compose.yaml`
（可选地只读查询你自己应用的 API），用人话告诉你——每条问题都带修复建议——
为什么下好的文件导入不了，为什么导入是整文件复制而不是硬链接。

[English](README.md)

*arr 全家桶的经典故障几乎从来不是应用本身的问题，而是路径布局：下载目录在
qBittorrent 和 Sonarr 里挂成了不同的容器路径、下载和媒体库分开挂载导致硬链接
不可能、一条不该存在的远程路径映射、PUID/PGID 不一致。arr-checkup 查的正是
这一层。

- **只读。** 绝不修改你的文件或应用配置。可选的 API 访问只发 GET 请求，且只
  发往你自己的应用。
- **零配置。** 指向 Compose 文件就能跑，核心检查不需要 API 密钥。
- **中英双语。** `--lang zh` 输出中文报告，也可自动检测。
- **适合 CI。** `--json` 输出，退出码有明确含义。
- **零依赖。** Node.js 18+，无需安装任何东西。
- **可照抄的修复。** 路径映射问题会直接给出要填的 Host / Remote Path /
  Local Path 准确值，不用猜。
- **`--explain` 布局评分。** 把你的挂载布局和理想 TRaSH 布局并排对照，
  0–100 分。
- **懂 anchors。** `x-common: &common` + `<<: *common` 的 Compose 文件能
  正确解析。

## 快速开始

```bash
# 在放 docker-compose.yaml 的目录里
npx arr-checkup

# 或指向别处
npx arr-checkup ~/homelab/media
npx arr-checkup docker-compose.yml --lang zh
```

试试自带示例：

```bash
npx arr-checkup examples/bad    # 经典错误布局
npx arr-checkup examples/good   # TRaSH Guides 推荐布局
```

## 输出长这样

```
🩺 arr-checkup — Sonarr/Radarr 导入与硬链接体检
正在检查 examples/bad/compose.yaml

✖ 错误  下载器把文件存到它容器里的「/downloads」，但「sonarr」没有任何挂载
覆盖这个路径——它根本看不见下好的文件，导入会报「路径不存在」。
   修复: 把同一个宿主机目录以完全相同的容器路径「/downloads」挂进
   「sonarr」，或添加远程路径映射……

⚠ 警告  「radarr」把下载目录和媒体库挂成了分开的卷（./movies:/movies,
./downloads:/completed）。硬链接无法跨越容器内的挂载点，所以每次导入都会
变成完整复制——占双倍空间、导入慢，删掉副本还会断种。
   修复: 改成一个挂载装下所有东西（TRaSH Guides 式）："./data:/data"……

3 个服务中共 1 个错误、5 个警告、0 个提示
```

## 检查项

| 级别 | 检查内容 |
| --- | --- |
| ✖ 错误 | 下载路径在 Sonarr/Radarr 里完全不可见、根目录不在任何挂载之下（API）、远程路径映射指向未挂载的本地路径（API）、路径不一致却没有远程路径映射（API）、没找到 *arr 服务 |
| ⚠ 警告 | 下载与媒体库分开挂载（硬链接不可能）、同一宿主机目录在两个容器里路径不同、下载与媒体位于不同文件系统、宿主机挂载路径不存在、全家桶 PUID/PGID 不一致、没有 /config 挂载、多余的远程路径映射（API）、qBittorrent/SABnzbd 分类缺失或保存路径在共享目录之外（API）、SABnzbd 完成目录对 Sonarr/Radarr 不可见（API） |
| ℹ 提示 | 单一 /data 挂载做对了、未设置 PUID/PGID、Compose 里没有下载器 |

## 可选 API 检查

配置 API 后，arr-checkup 还会核对根目录、远程路径映射和下载分类与实际情况
是否一致。通过环境变量配置：

```bash
export ARR_CHECKUP_SONARR_URL=http://localhost:8989
export ARR_CHECKUP_SONARR_API_KEY=...        # 设置 → 通用 → API 密钥
export ARR_CHECKUP_RADARR_URL=http://localhost:7878
export ARR_CHECKUP_RADARR_API_KEY=...
export ARR_CHECKUP_QBITTORRENT_URL=http://localhost:8080
export ARR_CHECKUP_QBITTORRENT_USERNAME=...  # 仅当 WebUI 开了认证
export ARR_CHECKUP_QBITTORRENT_PASSWORD=...
export ARR_CHECKUP_SABNZBD_URL=http://localhost:8080
export ARR_CHECKUP_SABNZBD_API_KEY=...        # 配置 → 通用 → API 密钥
npx arr-checkup
```

或在 Compose 文件旁放一个 `arr-checkup.json`（别提交到 git——自带
`.gitignore` 已忽略它）：

```json
{
  "sonarr": { "url": "http://localhost:8989", "apiKey": "..." },
  "qbittorrent": { "url": "http://localhost:8080" }
}
```

**隐私：** API 密钥只发往你自己的应用，绝不打印，也不会出现在报告里。无遥测，
不向任何其他地方发网络请求。`--no-api` 可完全跳过 API 检查。

## 选项

```
用法：arr-checkup [路径] [选项]

  路径              Compose 文件，或包含它的目录（默认：当前目录）

选项：
  --json            输出 JSON（适合 CI）
  --lang <en|zh>    报告语言（默认：跟随系统语言）
  --config <路径>   含 API 地址/密钥的 JSON 配置
  --no-api          即使配置了 API 也不做 API 检查
  --no-fs-check     跳过宿主机路径存在性/同文件系统检查
  --explain         当前布局与理想布局对照 + 布局评分（0-100）
  --strict          有警告时也以非零码退出
  --no-color        关闭颜色
  -h, --help        显示帮助
  -v, --version     显示版本
```

退出码：`0` 无错误 · `1` 有错误（或 `--strict` 时有警告）· `2` 无法运行。

## 与 TRaSH Guides 的关系

[TRaSH Guides](https://trash-guides.info/) 是 *arr 布局的黄金标准——单一
`/data` 挂载、硬链接、原子移动。arr-checkup 不替代它，而是检查*你的*布局
是否真的遵循了它，并用人话解释不遵循会坏在哪里。哪条结论看不懂，对应的
TRaSH 页面就是深入讲解。

它是只读 homelab 体检小家族的一员，另一个是查通用 Compose 文件的
[compose-checkup](https://github.com/zhangyuanyang3217/compose-checkup)。

## 参与贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CHANGELOG.md](CHANGELOG.md)。
欢迎 issue 和 PR，尤其是：

- **被误判的真实布局**（附最小 Compose 片段；误报就是 bug）。
- **更多下载器 / *arr 应用**（已识别 Lidarr、Readarr、Whisparr、
  Transmission、SABnzbd 等；欢迎更深的检查）。
- **翻译**：规则文案在 `src/i18n.js`。

开发：

```bash
npm test
node bin/arr-checkup.js examples/bad --lang zh
```

## 许可证

[MIT](LICENSE)
