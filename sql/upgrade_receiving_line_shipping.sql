-- 已有收货表的环境先执行本脚本，再发布后端。只新增表，可重复执行；不改历史整单关联。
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
