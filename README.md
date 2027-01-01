# 白玉兰FM

独立的网页电台播放器，支持手机和电脑。用户点选电台后开始收听。收藏、音量和上次选台保存在当前浏览器中。

## 本地运行

安装 Node.js 22 或更新版本，然后在仓库根目录执行：

```sh
npm ci
npm run dev
```

打开 http://127.0.0.1:8080 。改动 `public/` 下的文件后，重新运行 `npm run build` 并刷新页面。修改电台目录后也要重启预览服务，以便重新加载同源转发使用的电台清单。预览服务默认只监听本机，可以通过 `HOST` 和 `PORT` 调整监听地址和端口。

## 部署到远程服务器

用 `npm ci && npm run build` 生成 `dist/`，把整个目录发布到支持 HTTPS 的静态网站服务。纯静态部署直接向电台请求直播流。要使用与本地预览相同的 HLS 转发，可运行 `npm start` 提供页面和直播转发，并用 HTTPS 反向代理公开该服务。

仓库也提供 Caddy 容器配置。把域名的 DNS 指向服务器，开放 TCP 80 和 443，再在仓库根目录运行：

```sh
docker build -t web-radio-player .
docker run -d --name web-radio-player --restart unless-stopped \
  -e RADIO_SITE=radio.example.com -p 80:80 -p 443:443 \
  -v web-radio-data:/data -v web-radio-config:/config web-radio-player
```

将 `radio.example.com` 换成实际域名。Caddy 会为符合条件的域名自动申请和续期证书。如果已有 HTTPS 反向代理，也可以留空 `RADIO_SITE`，让 Caddy 在容器的 8080 端口提供 HTTP。

### Nginx 同端口 HTTP / HTTPS（可选）

当前电台站点在同一公网端口提供 HTTP 和 HTTPS。此行为由 Nginx 处理，不依赖前端构建或 Caddy。需要兼容明文访问时，在电台专用的 `listen ... ssl` 所在 `server` 块中使用以下规则，替换原有的 497 拒绝规则：

```nginx
error_page 497 = $uri$is_args$args;
```

修改前备份配置，执行 `nginx -t` 通过后再重载。分别用两种协议检查首页、`/yulan.png`、`/runtime.js` 和一个已启用转发的电台的 HLS 清单。HTTP 不加密，仅建议用于对照测试；不同协议下的收藏和播放记录相互独立。

## 维护电台

在 `public/stations.js` 维护电台目录和分组。保留现有电台的 `id`，以便用户继续使用收藏。按节目类型填写 `categories` 数组，可使用 `新闻资讯`、`音乐`、`交通出行`、`财经商业`、`戏曲故事`、`生活服务` 和 `体育`。例如交通音乐频道可同时使用 `["交通出行", "音乐"]`。优先使用 HTTPS 直播地址，并将 `format` 标为 `hls` 或 `audio`。将 PNG 或 JPEG 台标放入 `public/logos/`，用字母、数字、连字符或下划线命名，再将 `logo` 指向对应文件。未配置台标时，播放器显示电台名称缩写。

JavaScript HLS 播放要求上游允许网页来源跨域读取播放列表和分片。目录中带 `relay: true` 的 HLS 电台由 Node 服务同源转发，允许访问的上游主机维护在 `scripts/hls-relay.mjs`。iPhone 和 iPad 使用系统音量键调节音量。

第三方 hls.js 的许可证随构建输出发布在 `vendor/hls-license.txt`。
