# 打印中心的 Excel 只读查看

PC 打印列表使用同源 `/onlyoffice/` 下的 Docs API。点击「在线查看」时才加载查看器。表格来自当前任务的原始附件，也可从列表直接下载。查看和查看器内的打印不会更改任务状态。打印后在列表的「打印确认」栏手动确认对应任务。

## 服务边界

- `GET /api/print-tasks/{id}/office-view` 只接受正整数任务 ID。只读签名服务通过既有 Nginx 读取 `/api/print-tasks/{id}/original`，按任务 ID 和文件 SHA-256 区分追加件和重传版本。
- 浏览器获得有效期 15 分钟的签名配置。Docs 在隔离网络内使用签名地址取件。签名服务在发送前核对版本，文件变更时拒绝旧链接。取件临时文件在请求结束时关闭并删除。Docs 会在自身的存储卷内保留工作缓存。
- 禁止写入、批注和宏，无保存回调，无生产附件目录挂载。打印预览由 Docs 生成，屏幕缩放不改工作簿；仍需核对字体替代和分页。工作表查找只读取固定版本中可见的工作表标签，升级后若标签结构改变，仍可使用内置底栏。
- 这套部署依赖现有的 Tailscale 访问边界和原件接口权限。保持 Nginx 仅绑定 Tailscale。若以后原件接口增加用户鉴权，要同步改造签名入口和取件授权。不得将网关、Docs 或示例服务直接对公网开放。

## homeserver 部署

复制本目录下的 compose.yml、gateway.py、install_proxy.py、nginx.conf 到服务器的 /srv/shoe-office。仅首次部署时创建 internal 网络、连接现有 Nginx、把后端镜像里的开放许可 Noto CJK 字体复制到 fonts 目录。在该目录执行以下命令。

```bash
set -eu
umask 077
test ! -e .env
docker network create --internal shoe-excel-private
docker network connect shoe-excel-private nginx
backend=$(docker ps --filter 'name=^/shoe-factory-backend-' --format '{{.Names}}')
docker cp "$backend:/usr/share/fonts/opentype/noto" ./fonts
chmod 644 gateway.py
printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 48)" > .env
printf '%s\n' 'OFFICE_IMAGE=onlyoffice/documentserver@sha256:ca17889f10b11141cc6441836aebdd2835cf3e1b49681b2fd6e155c94b7850b3' >> .env
docker compose config --quiet
docker compose up -d --wait --wait-timeout 300
python3 -B install_proxy.py
```

服务更新时保留 .env 与已有卷。仅修改 gateway.py 时重建 files 服务以重新加载只读挂载。更新镜像前核对官方版本和摘要，重新验证工作表定位、打印和中文字体。普通主机重启保留 Docker 网络连接。单独重建 Nginx 容器时要将新容器再次接入 shoe-excel-private。

配置脚本会在本目录备份 Nginx 的 default.conf，保留绑定文件的 inode，先测试再平滑重载。失败时恢复原配置。前端按原发布流程独立发布。Vite 联调需要将 SHOE_API_TARGET 指向同时提供 API 和查看器的 Nginx。

## 验收和回退

- 本地执行 `python3 -B -m unittest discover -s deploy/onlyoffice` 和 `cd web && npm run build`。
- 检查两个容器健康、无宿主机端口。Nginx 的 `/onlyoffice/web-apps/apps/api/documents/api.js` 应返回 JavaScript，`/onlyoffice/example/` 应返回 404。检查 Grafana 的容器 CPU、内存工作集和内存限额占比。
- 打开一份带图片和多张附页的订单，检查只读状态、搜索切表、缩放、当前表打印预览及返回列表。核对同号不同份文件，确认原件哈希、打印次数和标志不变。
- 回退时先切回上一个 PC 前端版本。保留后续其他 Nginx 修改，仅移除 `BEGIN shoe-office` 至 `END shoe-office` 标记之间的配置，执行 `docker exec nginx nginx -t` 及 `docker exec nginx nginx -s reload`。确认原有业务入口正常后在 /srv/shoe-office 执行 `docker compose stop`，保留卷与密钥。
