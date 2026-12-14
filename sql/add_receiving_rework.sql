-- 存量库和新库均在收货表之后执行。原箱行保留首次实收快照，重收时写入新的收货批次。
CREATE TABLE IF NOT EXISTS receiving_rework_box (
  box_id bigint NOT NULL COMMENT '退回前的 receiving_record_box.id，每次实收只能退回一次',
  shipping_note_task_id bigint NOT NULL,
  task_no varchar(64) NOT NULL COMMENT '原出货单号快照',
  reason varchar(200) DEFAULT NULL,
  returned_at datetime NOT NULL,
  PRIMARY KEY (box_id),
  KEY idx_rework_task (shipping_note_task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='收货出货单退回重做记录';
