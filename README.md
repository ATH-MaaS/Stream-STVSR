# Stream-STVSR 项目主页

在 macOS 上双击 `start-preview.command` 启动本机预览。浏览器会打开 [项目主页](http://127.0.0.1:8786/)。预览期间请保持终端窗口打开，按 Control-C 即可停止服务。

如需迁移网页，请保留以下目录结构。网页使用相对路径，可以放在静态网站的子目录中，无需构建。

| 文件或目录 | 内容 |
| --- | --- |
| `index.html` | 主页入口、正文、作者、外链、BibTeX 和 SwiftVR 设计致谢 |
| `assets/` | 网页样式与交互脚本 |
| `video-worker.js` | 为 1440p 视频提供按需加载和拖动播放支持 |
| `figures/` | 标志、首图、流式推理图和训练图 |
| `comparisons/` | Tiger、Stone wall、Harbor 三组全图和局部对比图 |
| `videos/` | 每个片段的低清输入、720p 和 1440p 输出，以及两张封面 |

播放器默认使用 720p。选择 1440p 时会切换到相应的高分辨率输出。Paper、Code、Model 与 SwiftVR 指向外部网站，打开这些链接需要联网。

## 1440p 视频

三个原始 MP4 均超过 GitHub 的单文件上限。每个视频按字节拆分到 `videos/<片段名>/tiny-1440p/` 中，从 `000.bin` 开始编号，每片最多 4 MiB，未经重新编码。`videos/parts.json` 记录分片大小、原文件长度和 SHA-256 校验值。如需恢复原文件，在对应的分片目录中按文件名顺序拼接即可。例如在 macOS 或 Linux 上运行 `cat *.bin > ../tiny-1440p.mp4`。

部署时请保留根目录下的 `video-worker.js`，并通过 HTTPS（如 GitHub Pages）或本机预览地址打开网页。选择 1440p 时，浏览器会通过 Service Worker 按播放位置请求分片。如果浏览器禁用了 Service Worker，播放器会先下载该片段的全部分片，再合并播放。低清输入和 720p 视频仍使用普通 MP4，建议托管服务支持 HTTP Range 请求。
