-- 已执行旧版 add_receiving_record.sql 的环境，再执行本脚本。
-- 新环境先执行 add_receiving_record.sql；重复执行本脚本不会清空或覆盖业务数据。
-- 如历史数据存在同一订单关联多张出货单，唯一索引将报错；先核对，不自动删除记录。
DELIMITER $$
DROP PROCEDURE IF EXISTS migrate_receiving_idempotency$$
CREATE PROCEDURE migrate_receiving_idempotency()
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='receiving_record' AND column_name='request_id') THEN
        ALTER TABLE receiving_record ADD COLUMN request_id varchar(64) DEFAULT NULL COMMENT '手机提交幂等号';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='receiving_record' AND column_name='request_hash') THEN
        ALTER TABLE receiving_record ADD COLUMN request_hash varchar(64) DEFAULT NULL COMMENT '提交内容摘要';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='receiving_record' AND index_name='uk_receiving_record_request') THEN
        ALTER TABLE receiving_record ADD UNIQUE INDEX uk_receiving_record_request(request_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='receiving_record_shipping_note' AND index_name='uk_receiving_order_shipped') THEN
        ALTER TABLE receiving_record_shipping_note ADD UNIQUE INDEX uk_receiving_order_shipped(order_id);
    END IF;
END$$
DELIMITER ;
CALL migrate_receiving_idempotency();
DROP PROCEDURE migrate_receiving_idempotency;
