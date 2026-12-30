# 网络电台

独立的网页电台播放器，支持手机和电脑。用户点选电台后开始收听。收藏、音量和上次选台保存在当前浏览器中。

## 本地运行

安装 Node.js 22 或更新版本，然后在仓库根目录执行：

```sh
npm ci
npm run dev
```

打开 http://127.0.0.1:8080 。改动 `public/` 下的文件后，重新运行 `npm run build` 并刷新页面。预览服务默认只监听本机，可以通过 `HOST` 和 `PORT` 调整监听地址和端口。

## 部署到远程服务器

用 `npm ci && npm run build` 生成 `dist/`，把整个目录发布到支持 HTTPS 的静态网站服务。播放器、目录和 HLS 库都由站点提供，直播流由浏览器向各电台请求。

仓库也提供 Caddy 容器配置。把域名的 DNS 指向服务器，开放 TCP 80 和 443，再在仓库根目录运行：

```sh
docker build -t web-radio-player .
docker run -d --name web-radio-player --restart unless-stopped \
  -e RADIO_SITE=radio.example.com -p 80:80 -p 443:443 \
  -v web-radio-data:/data -v web-radio-config:/config web-radio-player
```

将 `radio.example.com` 换成实际域名。Caddy 会为符合条件的域名自动申请和续期证书。如果已有 HTTPS 反向代理，也可以留空 `RADIO_SITE`，让 Caddy 在容器的 8080 端口提供 HTTP。

## 维护电台

在 `public/stations.js` 维护电台目录。保留现有电台的 `id`，以便用户继续使用收藏。使用 HTTPS 直播地址，并将 `format` 标为 `hls`、`mp3` 或 `aac`。JavaScript HLS 播放要求上游允许网页来源跨域读取播放列表和分片。新增电台时用 Safari 和 Chrome 实际试听，并在 Wi-Fi 和移动网络上各验证一次。iPhone 和 iPad 使用系统音量键调节音量。

第三方 hls.js 的许可证随构建输出发布在 `vendor/hls-license.txt`。
