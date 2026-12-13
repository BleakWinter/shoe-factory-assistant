# 打印中心的 Excel 只读查看和临时分页

PC 打印列表使用同源 `/onlyoffice/` 下的 Docs API。点击「在线查看」时才加载查看器。表格来自当前任务的原始附件，也可从列表直接下载。查看和查看器内的打印不会更改任务状态。打印后在列表的「打印确认」栏手动确认对应任务。

## 调整本次打印

1. 在「在线查看」中切到目标工作表，点「调整分页」。当前工作表会在独立的临时副本中打开。副本也允许编辑单元格，打印前请检查内容。
2. 拖动外围蓝线调整打印范围，拖动中间的分页线调整每页内容。看不到蓝线时，可缩小右下角的显示比例，或点「视图」→「分页预览」。
3. 点「文件」→「打印」查看实际页数和图文位置。往下拖超出纸张容量时，原有的自动分页可能仍会生效。如需放下更多行，可在本次打印中调整缩放。
4. 「返回原件」或离开查看器后，系统不会保留副本里的调整。再次进入时从原件重新开始。「下载原件」始终下载归档的 Excel。

## 服务边界

- `GET /api/print-tasks/{id}/office-view` 只接受正整数任务 ID。只读签名服务通过既有 Nginx 读取 `/api/print-tasks/{id}/original`，按任务 ID 和文件 SHA-256 区分追加件和重传版本。
- 浏览器获得有效期 15 分钟的签名配置。Docs 在隔离网络内使用签名地址取件。签名服务在发送前核对版本，文件变更时拒绝旧链接。取件临时文件在请求结束时关闭并删除。Docs 会在自身的存储卷内保留工作缓存。
- 原件始终只读，没有保存回调。`GET /api/print-tasks/{id}/office-layout` 要求 `If-Match` 为带双引号的原件文档键。文件已变更时返回 412。每次都用新的随机文档键打开编辑会话，避免复用旧副本或与其他人共享更改。
- 副本的内部 `/discard/` 回调仅验证签名并应答，不读取回调指定的文件，不写回附件或订单数据。Nginx 不公开此回调。Docs 工作缓存由服务自行清理，退出不会立即清除其卷上的所有缓存。
- 两种模式均禁用宏、插件和批注，无生产附件目录挂载。打印预览由 Docs 生成。工作表查找和自动进入分页预览依赖固定版本的同源界面，升级后需复测底栏和「视图」菜单。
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

服务更新时保留 .env 与已有卷。已有只读服务升级到临时分页时，先更新本目录的 gateway.py 和 nginx.conf，再在 /srv/shoe-office 下执行以下命令，最后发布 PC 前端。无需重建 documents 容器或更新 Java 后端。

```bash
docker compose up -d --no-deps --force-recreate --wait files
python3 -B install_proxy.py
```

更新镜像前核对官方版本和摘要，重新验证工作表定位、打印和中文字体。普通主机重启保留 Docker 网络连接。单独重建 Nginx 容器时要将新容器再次接入 shoe-excel-private。

配置脚本会在本目录备份 Nginx 的 default.conf，保留绑定文件的 inode，先测试再平滑重载。失败时恢复原配置。前端按原发布流程独立发布。Vite 联调需要将 SHOE_API_TARGET 指向同时提供 API 和查看器的 Nginx。

## 验收和回退

- 本地执行 `python3 -B -m unittest discover -s deploy/onlyoffice` 和 `cd web && npm run build`。
- 检查两个容器健康、无宿主机端口。Nginx 的 `/onlyoffice/web-apps/apps/api/documents/api.js` 应返回 JavaScript，`/onlyoffice/example/` 应返回 404。检查 Grafana 的容器 CPU、内存工作集和内存限额占比。
- 打开一份带图片和多张附页的订单，检查只读状态、搜索切表、缩放、当前表打印预览及返回列表。核对同号不同份文件，确认原件哈希、打印次数和标志不变。
- 进入「调整分页」并拖动外框和页间分页线，检查打印预览。切换附页后返回原件，再次进入应保留所在工作表并恢复原始分页。重传原件后，旧窗口不得直接打开新版本副本。
- 回退时先切回上一个 PC 前端版本。保留后续其他 Nginx 修改，仅移除 `BEGIN shoe-office` 至 `END shoe-office` 标记之间的配置，执行 `docker exec nginx nginx -t` 及 `docker exec nginx nginx -s reload`。确认原有业务入口正常后在 /srv/shoe-office 执行 `docker compose stop`，保留卷与密钥。
