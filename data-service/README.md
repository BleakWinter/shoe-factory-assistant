# data-service

鞋厂数据处理服务。首版用 FastAPI 接收 Java 整理的货期明细，用 Pillow 绘制表格 PNG。

## 本地运行

在本目录使用 Python 3.12 或以上版本。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[test]'
python -m uvicorn shoe_factory_data.main:app --host 127.0.0.1 --port 8000
```

默认使用容器内的 Noto Sans CJK SC 或 macOS 的 STHeiti。可通过 `DATA_SERVICE_FONT_PATH` 指定支持中文的字体文件，`DATA_SERVICE_FONT_INDEX` 指定字体集合内的索引。指定路径时默认索引为 `0`。

## Docker

在本目录构建镜像。以下命令适用于本机调试，`shoe-factory-data` 是已连接到 Java 后端的自定义内网。

```bash
docker build -t shoe-factory-data-service .
docker run -d --name data-service --restart unless-stopped \
  --network bridge -p 127.0.0.1:8000:8000 shoe-factory-data-service
docker network connect shoe-factory-data data-service
```

本机可打开 `http://127.0.0.1:8000/docs` 调试，Java 通过内网调用 `http://data-service:8000/reports/delivery/render`。正式部署仅需容器互通时，创建容器时使用 `--network shoe-factory-data` 即可。

## 货期表格

```bash
curl --fail-with-body http://127.0.0.1:8000/reports/delivery/render \
  -H 'Content-Type: application/json' \
  --data '{
    "reportDate": "2026-11-13",
    "orderGroups": [
      {
        "orderNo": "E2682",
        "deliveryDate": "2026-11-09",
        "overdueDays": 4,
        "styles": [{"styleNo": "JCD-409-5-01", "pendingPairs": 16}]
      }
    ]
  }' \
  --output delivery.png
```

- Java 按订单和交期分组，组内传入已汇总的款号及待出货双数。服务按请求顺序排版，组内合并订单号和交期，订单号与交期顶端对齐，订单组之间用 2px 深绿线分隔。交期分两行：上行日期（较大字号），下行「逾期 N 天 / 今日到期 / 剩余 N 天」（较小字号），两行都按剩余天数着色：逾期红底红字、剩余 3 天内橙底、剩余 4–5 天黄底，剩余 6 天以上不着色。Java 可直接将 `200 image/png` 响应作为邮件附件。
- `deliveryDate` 可以是 `null`，图片显示「交期待确认」。`overdueDays` 省略时为 `0`。传入空的 `orderGroups` 时，图片显示「暂无预警订单」。
- 字段无效或图片高度超过 8192 像素时，返回 `422` JSON。单张图片绘制任务串行执行。

## 未出货尺码汇总图

`POST /reports/size-summary/render` 接收 Java 核验后的 `SizeSummaryReport`，返回 `image/png`。图片只包含表格：蓝色双层表头、橙色双码对照、订单数据行、合并款号单元格和底部合计；不绘制标题、时间、客户款号／颜色说明及脚注。款号后依次显示「面料」「里料/垫脚」两列，对应行字段为 `upperMaterial`、`liningMaterial`，保留换行并按内容增加行高，空值显示「—」。单码数量不转换；与固定对照不一致的双码保留原始组合并单独列出。每行、各尺码合计和总双数必须一致，否则返回 `422`；绘图与货期日报共用串行锁。

业务入口是 Java 的 `POST /api/orders/styles/size-summary`，请求字段为 `developmentNo` 和 `detailIds`。Java 重新读取所选明细、面料、里料/垫脚及出货引用，拒绝已出货、混款、缺少尺码或数量无法核对的请求。仅在尺码总数乘箱数恰好等于订单双数时，才按每箱配码换算。相同订单下的多条明细按单码／双码及面料、里料/垫脚分别汇总，用料不同的明细不合并，重复明细 ID 只计一次。

前端在款号的关联订单页默认勾选有尺码数据的未出货明细，生成后先预览，再下载 PNG。部署需同时发布 Java、前端和本服务。Java 默认请求 `http://data-service:8000/reports/size-summary/render`，可用 `APP_SIZE_SUMMARY_RENDER_URL` 覆盖，例如宿主机调试时设为 `http://127.0.0.1:8000/reports/size-summary/render`。

## 测试

```bash
python -m unittest discover -s tests -v
```
