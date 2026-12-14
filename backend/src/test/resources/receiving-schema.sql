-- Isolated integration-test database; no production connection.
CREATE TABLE IF NOT EXISTS `order_record` (
  `customer_id` bigint DEFAULT NULL COMMENT '工厂客户ID',
  `order_date` date DEFAULT NULL COMMENT '订单日期',
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',

  `order_no` varchar(128) DEFAULT NULL COMMENT '订单流水号',
  `customer_name` varchar(128) DEFAULT NULL COMMENT '客户名称',

  `box_image_url` varchar(512) DEFAULT NULL COMMENT '订单盒子图片访问链接',
  `box_image_path` varchar(512) DEFAULT NULL COMMENT '订单盒子图片本地路径',

  `development_nos` varchar(1024) DEFAULT NULL COMMENT '开发编号汇总，多个用逗号分隔，仅用于展示',

  `total_quantity` int NOT NULL DEFAULT 0 COMMENT '总对数',
  `total_carton_count` int NOT NULL DEFAULT 0 COMMENT '总箱数',

  `source_type` tinyint DEFAULT NULL COMMENT '订单来源: 1 Excel, 2 图片, 3 手动录入',
  `order_recognition_status` tinyint NOT NULL DEFAULT 0 COMMENT '订单识别状态: 0待识别, 1已识别, 2待人工处理, 3识别失败',
  `packing_recognition_status` tinyint NOT NULL DEFAULT 0 COMMENT '装箱单识别状态: 0待识别, 1已识别, 2待人工处理, 3识别失败',

  `remark` varchar(1024) DEFAULT NULL COMMENT '备注',
  `error_message` varchar(1024) DEFAULT NULL COMMENT '识别或处理错误信息',
  `order_error_message` varchar(1024) DEFAULT NULL COMMENT '订单识别错误信息',
  `packing_error_message` varchar(1024) DEFAULT NULL COMMENT '装箱单识别错误信息',

  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `order_record_detail` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',

  `order_id` bigint NOT NULL COMMENT '订单主表ID',

  `line_no` int DEFAULT NULL COMMENT '明细行号',

  `last_no` varchar(128) DEFAULT NULL COMMENT '楦头号',

  `development_no` varchar(128) DEFAULT NULL COMMENT '款号/开发编号',

  `customer_name` varchar(128) DEFAULT NULL COMMENT '客人',

  `customer_order_no` varchar(255) DEFAULT NULL COMMENT '客人订单号',

  `warehouse_store_no` varchar(128) DEFAULT NULL COMMENT '仓库号/店铺号',

  `delivery_date` date DEFAULT NULL COMMENT '交期/出货日期',

  `po_no` varchar(128) DEFAULT NULL COMMENT 'PO号',

  `customer_style_no` varchar(128) DEFAULT NULL COMMENT '客人型体号',

  `style_image_url` varchar(512) DEFAULT NULL COMMENT '图片访问链接',

  `style_image_path` varchar(512) DEFAULT NULL COMMENT '图片本地路径',

  `english_color` varchar(255) DEFAULT NULL COMMENT '英文颜色',

  `english_material` varchar(255) DEFAULT NULL COMMENT '英文材质',

  `upper_material` text DEFAULT NULL COMMENT '面料',

  `lining_material` text DEFAULT NULL COMMENT '里料/垫脚',

  `accessory` varchar(512) DEFAULT NULL COMMENT '饰扣/鞋带',

  `insole_platform` varchar(512) DEFAULT NULL COMMENT '包中底/水台',

  `outsole` text DEFAULT NULL COMMENT '大底',

  `trademark` varchar(255) DEFAULT NULL COMMENT '商标',

  `size_quantities_json` json DEFAULT NULL COMMENT '尺码数量JSON，例如 {"35":10,"36":20}',

  `quantity` int NOT NULL DEFAULT 0 COMMENT '双数',

  `carton_count` int NOT NULL DEFAULT 0 COMMENT '箱数',

  `carton_start` varchar(128) DEFAULT NULL COMMENT 'CTN START/开始箱号',

  `carton_end` varchar(128) DEFAULT NULL COMMENT 'CTN END/结束箱号',

  `source_sheet_name` varchar(128) DEFAULT NULL COMMENT '来源sheet',

  `row_index` int DEFAULT NULL COMMENT 'Excel行号',

  `remark` varchar(1024) DEFAULT NULL COMMENT '备注',

  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',

  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `order_packing_detail` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',

  `order_id` bigint NOT NULL COMMENT '订单主表ID',
  `line_no` int DEFAULT NULL COMMENT '明细行号',

  `style_image_path` varchar(512) DEFAULT NULL COMMENT '图片本地路径',
  `company_style_no` varchar(128) DEFAULT NULL COMMENT '公司款号',
  `customer_name` varchar(128) DEFAULT NULL COMMENT '客人',
  `customer_order_no` varchar(255) DEFAULT NULL COMMENT '客人订单号',
  `warehouse_store_no` varchar(128) DEFAULT NULL COMMENT '仓库号/店铺号',
  `po_no` varchar(128) DEFAULT NULL COMMENT 'PO号',
  `customer_style_no` varchar(128) DEFAULT NULL COMMENT 'STYLE/客人款号',
  `customer_color` varchar(255) DEFAULT NULL COMMENT 'COLOR/客人颜色',
  `material` varchar(255) DEFAULT NULL COMMENT 'MATERIAL/面料材质',
  `item_number` varchar(128) DEFAULT NULL COMMENT 'ITEM NUMBER/项目编号',
  `trademark` varchar(255) DEFAULT NULL COMMENT '商标',
  `size_quantities_json` json DEFAULT NULL COMMENT '尺码数量JSON，例如 {"6.5/36":10}',

  `carton_count` int NOT NULL DEFAULT 0 COMMENT 'CTNS',
  `total_pairs` int NOT NULL DEFAULT 0 COMMENT 'TTL PRS',
  `carton_start` varchar(128) DEFAULT NULL COMMENT 'CTN START/开始箱号',
  `carton_end` varchar(128) DEFAULT NULL COMMENT 'CTN END/结束箱号',


  `source_sheet_name` varchar(128) DEFAULT NULL COMMENT '来源sheet',
  `row_index` int DEFAULT NULL COMMENT 'Excel行号',
  `remark` varchar(1024) DEFAULT NULL COMMENT '备注',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `order_detail_process` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',

  `order_id` bigint NOT NULL COMMENT '订单主表ID',
  `order_detail_id` bigint NOT NULL COMMENT '订单明细ID',

  `process_type` tinyint NOT NULL COMMENT '处理类型: 1订包装, 2定大底, 3定中底, 4定跟, 5内盒贴标, 6外箱贴标, 7出货单打印',

  `process_status` tinyint NOT NULL DEFAULT 1 COMMENT '处理状态: 1已处理',

  `process_count` int NOT NULL DEFAULT 1 COMMENT '处理次数',

  `last_process_at` datetime DEFAULT NULL COMMENT '最后处理时间',

  `remark` varchar(1024) DEFAULT NULL COMMENT '备注',

  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `shoe_style_config` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `development_no` varchar(128) NOT NULL COMMENT '开发编号',
  `box_spec` varchar(128) DEFAULT NULL COMMENT '盒规',
  `inner_box_type_id` bigint DEFAULT NULL COMMENT '默认内盒类型ID',
  `net_weight_per_pair` decimal(10,3) DEFAULT NULL COMMENT '净重/双，单位 kg',
  `gross_weight_per_pair` decimal(10,3) DEFAULT NULL COMMENT '毛重/双，单位 kg',
  `shoe_price` decimal(10,2) DEFAULT NULL COMMENT '鞋子单价',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `shipping_note_task` (
  `customer_id` bigint DEFAULT NULL COMMENT '工厂客户ID',
  `source_type` tinyint NOT NULL DEFAULT 1 COMMENT '1 Excel出货单，3 手工确认出货',
  `request_id` varchar(64) DEFAULT NULL COMMENT '手工出货幂等编号',
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `task_no` varchar(64) NOT NULL COMMENT '出货单任务编号',
  `recipient_name` varchar(128) DEFAULT NULL COMMENT '收货单位',
  `shipping_date` date DEFAULT NULL COMMENT '出货日期',
  `invoice_nos` varchar(1024) DEFAULT NULL COMMENT '发票编号汇总',
  `development_nos` varchar(1024) DEFAULT NULL COMMENT '开发编号汇总',
  `item_count` int NOT NULL DEFAULT 0 COMMENT '出货单明细行数',
  `total_pairs` int NOT NULL DEFAULT 0 COMMENT '合计双数',
  `total_carton_count` int NOT NULL DEFAULT 0 COMMENT '合计件数/箱数',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `shipping_note_task_item` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `task_id` bigint NOT NULL COMMENT '出货单任务ID',
  `line_no` int NOT NULL DEFAULT 0 COMMENT '任务内行号',
  `order_id` bigint DEFAULT NULL COMMENT '订单主表ID',
  `source_detail_id` bigint NOT NULL COMMENT '来源订单明细ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',

  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS customer_config (
    id bigint NOT NULL AUTO_INCREMENT,
    code varchar(30) NOT NULL,
    name varchar(50) NOT NULL,
    recipient_name varchar(128) NOT NULL,
    input_mode varchar(16) NOT NULL,
    enabled tinyint(1) NOT NULL DEFAULT 1,
    created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id), UNIQUE KEY uk_customer_code (code), UNIQUE KEY uk_customer_recipient (recipient_name)
 );

CREATE TABLE IF NOT EXISTS `receiving_record` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `record_no` varchar(64) NOT NULL COMMENT '收货记录编号',
  `request_id` varchar(64) DEFAULT NULL COMMENT '手机提交幂等号；旧记录可为空',
  `request_hash` varchar(64) DEFAULT NULL COMMENT '提交内容摘要，防止幂等号复用',
  `status` varchar(32) NOT NULL DEFAULT 'DRAFT' COMMENT 'DRAFT=收货中, RECEIVED=已收货待开单, CLOSED=已完成',
  `order_count` int NOT NULL DEFAULT 0 COMMENT '涉及订单数',
  `received_box_count` int NOT NULL DEFAULT 0 COMMENT '本次实收箱数',
  `received_pairs` int NOT NULL DEFAULT 0 COMMENT '本次实收双数',
  `short_box_count` int NOT NULL DEFAULT 0 COMMENT '本次未满箱数',
  `operator` varchar(64) DEFAULT NULL COMMENT '收货人',
  `remark` varchar(500) DEFAULT NULL COMMENT '备注',
  `finished_at` datetime DEFAULT NULL COMMENT '结束收货时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `receiving_record_box` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `record_id` bigint NOT NULL COMMENT '收货记录ID',
  `order_id` bigint NOT NULL COMMENT '订单ID',
  `order_detail_id` bigint DEFAULT NULL COMMENT '订单明细ID（开发编号行）',
  `packing_detail_id` bigint DEFAULT NULL COMMENT '装箱明细ID',
  `order_no` varchar(128) DEFAULT NULL COMMENT '订单号快照',
  `development_no` varchar(128) DEFAULT NULL COMMENT '开发编号快照',
  `carton_no` varchar(64) NOT NULL COMMENT '箱号',
  `expected_pairs` int NOT NULL DEFAULT 0 COMMENT '应装双数',
  `actual_pairs` int NOT NULL DEFAULT 0 COMMENT '实收双数',
  `received` tinyint NOT NULL DEFAULT 0 COMMENT '是否已收 0=未收,1=已收',
  `short_reason` varchar(64) DEFAULT NULL COMMENT '未满原因：缺码/无外箱/缺双/待补货/其他',
  `operator` varchar(64) DEFAULT NULL COMMENT '收货人',
  `received_at` datetime DEFAULT NULL COMMENT '确认收货时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS `receiving_record_shipping_note` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `record_id` bigint NOT NULL COMMENT '收货记录ID',
  `order_id` bigint NOT NULL COMMENT '订单ID',
  `shipping_note_task_id` bigint NOT NULL COMMENT '出货单任务ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`)
 );

CREATE TABLE IF NOT EXISTS receiving_rework_box (
  box_id bigint PRIMARY KEY,
  shipping_note_task_id bigint NOT NULL,
  task_no varchar(64) NOT NULL,
  reason varchar(200),
  returned_at datetime NOT NULL
);

CREATE UNIQUE INDEX uk_receipt_request ON receiving_record(request_id);

CREATE UNIQUE INDEX uk_receipt_box ON receiving_record_box(record_id,order_id,carton_no);

CREATE UNIQUE INDEX uk_receipt_shipped ON receiving_record_shipping_note(order_id);

CREATE UNIQUE INDEX uk_ship_request ON shipping_note_task(request_id);
CREATE TABLE IF NOT EXISTS receiving_record_shipping_line (
 id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
 record_id bigint NOT NULL, order_id bigint NOT NULL, order_detail_id bigint NOT NULL,
 shipping_note_task_id bigint NOT NULL, created_at datetime DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(order_detail_id)
);
