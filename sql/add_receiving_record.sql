-- 收货记录相关表；先选择实际使用的业务数据库。
-- 新增收货记录头、箱明细、历史整单关联和按款明细行关联；不改老 shipping_note_task。
-- 可重复执行。PC 仍按老逻辑直接创建出货单；从收货记录开单时才写关联表。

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
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_receiving_record_no` (`record_no`),
  UNIQUE KEY `uk_receiving_record_request` (`request_id`),
  KEY `idx_receiving_record_status_created` (`status`, `created_at`),
  KEY `idx_receiving_record_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='收货记录主表';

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
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_receiving_record_box` (`record_id`, `order_id`, `carton_no`),
  KEY `idx_receiving_record_box_record` (`record_id`),
  KEY `idx_receiving_record_box_order` (`order_id`),
  KEY `idx_receiving_record_box_detail` (`order_detail_id`),
  KEY `idx_receiving_record_box_carton_no` (`carton_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='收货记录箱明细：订单首次进入记录时生成该单全部应收箱，未收箱 received=0';

CREATE TABLE IF NOT EXISTS `receiving_record_shipping_note` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `record_id` bigint NOT NULL COMMENT '收货记录ID',
  `order_id` bigint NOT NULL COMMENT '订单ID',
  `shipping_note_task_id` bigint NOT NULL COMMENT '出货单任务ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_receiving_record_shipping_note` (`record_id`, `order_id`, `shipping_note_task_id`),
  UNIQUE KEY `uk_receiving_order_shipped` (`order_id`),
  KEY `idx_receiving_record_shipping_note_task` (`shipping_note_task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='收货记录与出货单的可选关联；老逻辑直接建单不写此表';

-- 按订单明细行关联；旧 receiving_record_shipping_note 保留用于读取历史整单关联。
CREATE TABLE IF NOT EXISTS `receiving_record_shipping_line` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `record_id` bigint NOT NULL,
  `order_id` bigint NOT NULL,
  `order_detail_id` bigint NOT NULL,
  `shipping_note_task_id` bigint NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_receiving_detail_shipped` (`order_detail_id`),
  KEY `idx_receiving_line_record` (`record_id`),
  KEY `idx_receiving_line_order` (`order_id`),
  KEY `idx_receiving_line_task` (`shipping_note_task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='收货记录与按款明细行开出的出货单关联';
