# 绵音 · ASMR300 第三方客户端

> 一个为 [asmr-300.com](https://asmr-300.com) 做的安卓客户端，把网页版重新排成手机上顺手的布局。零第三方依赖、不套 Gradle，整个 App 不到 120 KB。

![Platform](https://img.shields.io/badge/platform-Android%207.0%2B-3DDC84?style=flat-square&logo=android&logoColor=white)
![Size](https://img.shields.io/badge/size-117%20KB-blue?style=flat-square)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-orange?style=flat-square)

> ⚠️ 非官方作品，与站点官方无任何关联。仅供个人学习与技术交流使用。

---

## 目录

- [为什么做这个](#为什么做这个)
- [功能](#功能)
- [截图](#截图)
- [安装](#安装)
- [权限说明](#权限说明)
- [自己编译](#自己编译)
- [技术说明](#技术说明)
- [已知限制](#已知限制)
- [常见问题](#常见问题)
- [更新日志](#更新日志)
- [免责声明](#免责声明)

---

## 为什么做这个

站点本身是网页版，手机上打开要一直双指缩放、按钮小得点不中。这个客户端做了三件事：

1. **重排布局** — 把内容改成适合手指的卡片 / 列表，支持三种布局切换
2. **原生请求** — 把站点接口封装成原生 HTTP，绕开浏览器的跨域限制
3. **补齐播放器功能** — 网页版没有的字幕、歌词、缓存、定时、AB 循环等

---

## 功能

### 📚 浏览

| 功能 | 说明 |
|---|---|
| 首页 | 最新收录 / 最热下载 / 评分最高 / 最新发售 / 随便逛逛，滚动加载，排序栏固定在顶部 |
| 标签筛选 | 圆角标签多选，支持 AND 组合；常用标签可 ★ 收藏固定 |
| 搜索 | 关键词搜索、历史记录、热门标签、只看有字幕；输入 RJ 号直接跳作品 |
| 作品详情 | 全部标签、统计、章节搜索、断点续听 |

### 🎧 播放

| 功能 | 说明 |
|---|---|
| 流式播放 | 整部或单章，点「播放全部」直接进全屏播放器 |
| 后台播放 | 前台服务 + MediaSession，通知栏 / 锁屏 / 耳机线控都可控 |
| 歌词页 | 全屏字幕列表，当前行高亮自动滚动，点击任意行跳转 |
| 卡拉OK高亮 | 当前行按播放进度从左往右填充 |
| 字幕支持 | VTT / SRT / LRC / ASS / SSA / SBV / TTML / JSON / 纯文本，自动按文件名匹配 |
| AB 循环 | 标记起止点反复听某一段 |
| 睡眠定时 | 15/30/60/90 分钟，最后 8～25 秒音量渐弱再停 |
| 倍速 / 音质 | 0.5x～2.0x；原始码率或低码率 m4a |
| 队列续播 | 本地播放自动把同作品其他音频排进队列 |
| 防社死 | 播放前检查耳机，外放会先问一句（可关） |
| 来电暂停 | 来电 / 通话中自动暂停（可关） |

### ⭐ 管理

| 功能 | 说明 |
|---|---|
| 收藏 | 一键收藏 / 稍后再看，系统夹 + 自建夹，图标显示首个作品封面 |
| 批量操作 | 收藏夹多选，批量下载或批量移除 |
| 每日三十 | 每天自动挑 30 个没推荐过的作品，可回看 60 天；支持排除标签、必含配额、只看字幕 |
| 下载 | 作品 → 章节两级管理，断点续传、整组清空 |
| 自动下载 | 播放时边听边存到下载目录，下次读本地 |
| 下载目录 | 可用系统文件选择器指定任意位置 |
| 播放记录 | 记住每个作品进度，章节列表标出「上次听到」 |

### 🎨 外观

- 黑色 / 白色 / 粉色三套主题，可跟随系统深浅色
- 三种列表布局（卡片两列 / 三列 / 单列），全站同步
- 平板横屏适配，大屏自动增列
- 页面切换动画、播放器氛围背景

---

## 截图

> 截图中的作品封面与文字已做马赛克处理，只保留界面结构便于预览。

| 首页 | 标签筛选 |
|---|---|
| ![](docs/screenshots/12-home-cards.png) | ![](docs/screenshots/17-tag-multi.png) |

| 作品详情 | 歌词页 |
|---|---|
| ![](docs/screenshots/24-detail-buttons.png) | ![](docs/screenshots/28-karaoke.png) |

| 播放器 | 每日三十 |
|---|---|
| ![](docs/screenshots/23-player-bg.png) | ![](docs/screenshots/30-daily30.png) |

| 收藏夹 | 设置 |
|---|---|
| ![](docs/screenshots/31-playlist-covers.png) | ![](docs/screenshots/40-settings-no-account.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)

---

## 安装

1. 到 [Releases](https://github.com/qIANYX233/-miyin-android/releases/latest) 下载 `mianyin-v1.0.apk`
2. 传到手机安装（首次可能需要在系统设置里允许「安装未知来源应用」）
3. 打开，登录站点账号即可同步收藏

**系统要求**：Android 7.0（API 24）及以上 · 约 117 KB

---

## 权限说明

| 权限 | 用途 | 能不能拒绝 |
|---|---|---|
| 网络 / 网络状态 | 加载作品、封面、音频 | 不能 |
| 通知 | 后台播放的通知栏控制 | 建议给，否则后台播放会被系统回收 |
| 显示在其他应用上层 | 悬浮字幕 | **能**，只是用不了悬浮字幕 |
| 读取电话状态 | 来电自动暂停 | **能**，只是来电暂停失效 |

**没有**申请通讯录、短信、定位、相机、录音等任何无关权限。

---

## 自己编译

不需要 Android Studio 和 Gradle，用脚本直接走 aapt2 → javac → d8 → apksigner：

```powershell
# 需要 JDK 和 Android SDK build-tools，放在 _tools/ 下
.\build.ps1
```

会输出 `asmr300.apk`。

构建链细节见 [docs/技术说明.md](docs/技术说明.md)。

---

## 技术说明

- 原生 `Activity` + 全屏 `WebView` 加载本地页面
- 所有 HTTP 走 `@JavascriptInterface` 桥接，用 `HttpURLConnection` 发请求
  （站点接口只放行自己的域名，浏览器里直接 fetch 会被 CORS 拦）
- 前端是单个 IIFE 的原生 JS，没有框架
- 手写构建链，不依赖 Gradle

**代码结构**

```
app/
├── AndroidManifest.xml
├── src/com/feiyu/asmr300/
│   ├── MainActivity.java    WebView 容器 + 权限申请
│   ├── Bridge.java          原生桥接（HTTP / 下载 / 存储 / 悬浮窗 / 电话监听）
│   └── MediaSvc.java        前台服务 + MediaSession
├── assets/
│   ├── index.html
│   ├── css/app.css
│   └── js/app.js            整个前端（单文件）
└── res/                     图标与主题
```

---

## 已知限制

- **评论、评分、相似推荐没做** — 站点对应接口返回 404 或结构不明
- **自建收藏夹删不掉** — 站点没有删除播放列表的接口
- **悬浮字幕切后台会卡顿** — WebView 被系统降频，需要用歌词页代替

---

## 常见问题

遇到问题先看 [**FAQ.md**](FAQ.md)，覆盖安装、登录、播放、字幕、下载、网络、收藏等 10 类共 40 多个问题。

---

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)

---

## 免责声明

本软件为非官方第三方客户端，与 asmr-300.com 官方无任何关联。

所有内容版权归原作者及站点所有。本软件仅提供访问方式，不存储、不传播任何内容。

仅供个人学习与技术交流使用，请于下载后 24 小时内删除。
