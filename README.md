# SS_tools_web（鸭鸭图 Web 版）

基于 Vue 3 + TypeScript + Web Worker 实现的纯前端本地鸭鸭图隐写工具，完全兼容 [copyangle/SS_tools](https://github.com/copyangle/SS_tools) V1.2 格式。

## 功能特性

- **图片 / 视频 / 文本隐写**：支持将 PNG/JPG/WebP 图片、MP4/WebM/MOV 视频（无损 `.binpng` 封装，保留完整音视频轨）及 UTF-8 文本隐藏进鸭鸭图 PNG。
- **双向互通**：与官方 `SS_tools`（Windows / macOS / ComfyUI 节点）比特级兼容，支持 `2 / 6 / 8-bit` LSB 位宽与 SHA-256 流密码保护。
- **纯本地离线运行**：核心算法在 Web Worker 中执行，采用纯 TypeScript 无损 PNG 编解码，规避浏览器 Canvas Alpha 预乘失真，文件不上传服务器。

## 本地开发

```bash
npm install
npm run dev
```

## 测试与构建

```bash
npm test        # 运行核心编解码单元测试
npm run build   # TypeScript 类型检查并构建生产包
```

如需运行与官方 `SS_tools` 二进制的双向互通测试，可指定本地 `SS_tools` 目录：

```bash
SS_TOOLS_DIR=/path/to/SS_tools npm test
```

## 开源协议与声明

本项目采用 [MIT License](./LICENSE) 开源，仅供个人学习、研究、技术演示及数据隐私保护使用，请勿用于任何违反当地法律法规的用途。

