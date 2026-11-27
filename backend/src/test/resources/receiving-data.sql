INSERT INTO customer_config(id,code,name,recipient_name,input_mode,enabled) VALUES(1,'DAWEI','达为','达为鞋业','EXCEL',1);
INSERT INTO order_record(id,customer_id,order_no,customer_name,source_type,order_recognition_status,packing_recognition_status,created_at) VALUES(1,1,'26251','联调客户',1,1,1,'2020-01-01 00:00:00');
INSERT INTO order_record(id,customer_id,order_no,customer_name,source_type,order_recognition_status,packing_recognition_status,created_at) VALUES(2,1,'26251','联调客户',1,1,1,'2020-01-01 00:00:00');
INSERT INTO order_record(id,customer_id,order_no,customer_name,source_type,order_recognition_status,packing_recognition_status,created_at) VALUES(3,1,'26240','联调客户',1,1,1,'2020-01-01 00:00:00');
INSERT INTO order_record_detail(id,order_id,line_no,development_no,quantity,carton_count,carton_start,carton_end,size_quantities_json,delivery_date) VALUES(11,1,1,'A102',20,2,'001','002','{"40":20}','2026-12-01');
INSERT INTO order_packing_detail(id,order_id,line_no,company_style_no,total_pairs,carton_count,carton_start,carton_end,size_quantities_json) VALUES(111,1,1,'A102',20,2,'001','002','{"40":10}');
INSERT INTO order_record_detail(id,order_id,line_no,development_no,quantity,carton_count,carton_start,carton_end,size_quantities_json,delivery_date) VALUES(12,1,1,'A103',10,1,'003','003','{"40":10}','2026-12-01');
INSERT INTO order_packing_detail(id,order_id,line_no,company_style_no,total_pairs,carton_count,carton_start,carton_end,size_quantities_json) VALUES(112,1,1,'A103',10,1,'003','003','{"40":10}');
INSERT INTO order_record_detail(id,order_id,line_no,development_no,quantity,carton_count,carton_start,carton_end,size_quantities_json,delivery_date) VALUES(21,2,1,'A104',10,1,'004','004','{"40":10}','2026-12-01');
INSERT INTO order_packing_detail(id,order_id,line_no,company_style_no,total_pairs,carton_count,carton_start,carton_end,size_quantities_json) VALUES(121,2,1,'A104',10,1,'004','004','{"40":10}');
INSERT INTO order_record_detail(id,order_id,line_no,development_no,quantity,carton_count,carton_start,carton_end,size_quantities_json,delivery_date) VALUES(31,3,1,'B205',10,1,'001','001','{"40":10}','2026-12-01');
INSERT INTO order_packing_detail(id,order_id,line_no,company_style_no,total_pairs,carton_count,carton_start,carton_end,size_quantities_json) VALUES(131,3,1,'B205',10,1,'001','001','{"40":10}');

-- A malformed order must remain visible without blocking healthy orders.
INSERT INTO order_record(id,customer_id,order_no,customer_name,source_type,created_at) VALUES(4,1,'INVALID-PACKING','联调客户',1,'2020-01-01 00:00:00');
INSERT INTO order_record_detail(id,order_id,line_no,development_no,quantity,carton_count,carton_start,carton_end,size_quantities_json) VALUES(41,4,1,'C300-05',16,2,'34600','34601','{"40":16}');
INSERT INTO order_packing_detail(id,order_id,line_no,company_style_no,total_pairs,carton_count,carton_start,carton_end,size_quantities_json) VALUES(141,4,1,'C300',16,2,'34600','34601','{"40":8}');
