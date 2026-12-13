-- หัวข้อแจ้งเตือนใหม่ cod_collected ("ไรเดอร์รับเงินเก็บปลายทางแล้ว")
-- ตั้งช่องทาง/ปิดเปิด + แก้ข้อความได้ในหน้าตั้งค่าแจ้งเตือน (ใส่ชนิดเดิมครบทุกตัว ไม่ทำแถวเดิมหลุด constraint)

alter table public.notification_settings
  drop constraint if exists notification_settings_notification_type_check;

alter table public.notification_settings
  add constraint notification_settings_notification_type_check check (
    notification_type in (
      'payment', 'new_table', 'new_pos_order', 'new_qr_order', 'new_buffet_order',
      'new_delivery_order', 'kitchen_order', 'buffet_expiring', 'stock_alert',
      'order_cancelled', 'approval', 'service_request', 'attendance_clock_in',
      'attendance_clock_out', 'test', 'activation_nudge', 'subscription_expiring',
      'daily_summary', 'ops_checklist', 'new_online_order', 'salary_advance_request',
      'pass_purchase', 'ad_order', 'cod_collected'
    )
  );

alter table public.notification_templates
  drop constraint if exists notification_templates_notification_type_check;

alter table public.notification_templates
  add constraint notification_templates_notification_type_check check (
    notification_type in (
      'payment', 'new_table', 'new_pos_order', 'new_qr_order', 'new_buffet_order',
      'new_delivery_order', 'kitchen_order', 'buffet_expiring', 'stock_alert',
      'order_cancelled', 'approval', 'service_request', 'attendance_clock_in',
      'attendance_clock_out', 'test', 'activation_nudge', 'subscription_expiring',
      'daily_summary', 'ops_checklist', 'new_online_order', 'salary_advance_request',
      'pass_purchase', 'ad_order', 'cod_collected'
    )
  );
