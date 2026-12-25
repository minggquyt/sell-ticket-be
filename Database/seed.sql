-- Local Compose only. Run explicitly after schema.sql (see Database/README.md).
BEGIN;
SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh';

DO $$
BEGIN
  IF current_database() <> 'sell_ticket' OR current_user <> 'ticket_dev' THEN
    RAISE EXCEPTION 'Seed requires the local Compose database sell_ticket and role ticket_dev';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND (table_name, column_name) IN (
        ('seats', 'held_price'), ('events', 'sale_start_time'), ('events', 'sale_end_time')
      )) <> 3 THEN
    RAISE EXCEPTION 'Apply missing migrations 001 and 002 first (see Database/README.md)';
  END IF;
END $$;

-- Hash generated with Backend/src/utils/password.util.js. Never reset a password
-- or grant a role to an existing account. A conflicting email aborts the transaction.
INSERT INTO public.users (id, email, full_name, phone, role, created_at, password) VALUES
  ('de000000-0000-4000-8000-000000000001', 'admin@example.test', 'Quản trị Demo', '0900000001', 'ADMIN', now() - interval '31 days',
   'scrypt$16384$8$5$6f8284751522e4917edf37fd37830a94$881d8d4ab5c6baf6496ef6d6fb3bab12e345e795aa2cef5e7a793a314a8570d7b9ef611762006a71d2be621088da966b4e94dae107f86c726943bdb0f57eb31e')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.categories (name)
VALUES ('Âm nhạc'), ('Lễ hội'), ('Hội thảo'), ('Hài kịch'), ('Thể thao')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.cities (name) VALUES ('Hà Nội'), ('TP.HCM')
ON CONFLICT (name) DO NOTHING;

-- Only add seats for events inserted by this run.
WITH fixtures (n, title, category, city, venue, kind, day_offset, show_time, sale, price, photo, description) AS (
  VALUES
    (1, 'Mùa gió hát', 'Âm nhạc', 'Hà Nội', 'Nhà hát Tháng Tám',
     'SEAT_BASED', 14, '19:30', 'ON_SALE', 350000, '1514525253161-7a46d19cd819',
     'Đêm nhạc acoustic với guitar mộc, cello và những câu chuyện về Hà Nội.'),
    (2, 'Sóng âm bên sông', 'Lễ hội', 'TP.HCM', 'Công viên bờ sông',
     'ZONE_BASED', 18, '17:00', 'ON_SALE', 250000, '1470225620780-dba8ba36b745',
     'Ba sân khấu ngoài trời, khu ẩm thực và các ban nhạc indie biểu diễn đến tối.'),
    (3, 'Từ bản phác đến sản phẩm', 'Hội thảo', 'TP.HCM', 'Trung tâm Sáng tạo',
     'SEAT_BASED', 21, '09:00', 'ON_SALE', 150000, '1540575467063-178a50c2df87',
     'Thực hành thiết kế nguyên mẫu và phỏng vấn người dùng theo nhóm nhỏ.'),
    (4, 'Chuyện công sở', 'Hài kịch', 'Hà Nội', 'Sân khấu Phố Nhỏ',
     'SEAT_BASED', 25, '20:00', 'ON_SALE', 180000, '1503095396549-807759245b35',
     'Bốn diễn viên hài độc thoại kể chuyện đi làm và ứng tác cùng khán giả.'),
    (5, 'Bước chạy bình minh', 'Thể thao', 'Hà Nội', 'Công viên Thống Nhất',
     'ZONE_BASED', 28, '06:00', 'ON_SALE', 120000, '1552674605-db6ffd4facb5',
     'Giải chạy cộng đồng 5 km với trạm tiếp nước và huy chương hoàn thành.'),
    (6, 'Thành phố lên đèn', 'Âm nhạc', 'TP.HCM', 'Sân vận động Ánh Sao',
     'ZONE_BASED', 32, '19:00', 'ON_SALE', 450000, '1501386761578-eac5c94b800a',
     'Đêm nhạc điện tử kết hợp trình diễn ánh sáng trên sân khấu ngoài trời.'),
    (7, 'Ngày hội sắc màu', 'Lễ hội', 'Hà Nội', 'Quảng trường Hoa Nắng',
     'ZONE_BASED', 40, '15:00', 'UPCOMING', 200000, '1527529482837-4698179dc6ce',
     'Khám phá các gian hàng thủ công, vẽ tranh và tham gia diễu hành đường phố.'),
    (8, 'Bóng rổ cuối tuần', 'Thể thao', 'TP.HCM', 'Nhà thi đấu Phú Thọ',
     'SEAT_BASED', 45, '18:30', 'UPCOMING', 100000, '1546519638-68e109498ffc',
     'Trận chung kết bóng rổ giao hữu và thử thách ném rổ giữa hiệp.'),
    (9, 'Một tối ngẫu hứng', 'Hài kịch', 'TP.HCM', 'Sân khấu Bến Sông',
     'SEAT_BASED', -3, '20:00', 'CLOSED', 220000, '1507679799987-c73779587ccf',
     'Đêm kịch ứng tác lấy cảm hứng từ những tình huống khán giả đề xuất.'),
    (10, 'Ngày hội công nghệ mở', 'Hội thảo', 'Hà Nội', 'Trung tâm Hội nghị',
     'ZONE_BASED', -7, '08:30', 'CLOSED', 160000, '1511578314322-379afb476865',
     'Gặp gỡ các nhóm phát triển phần mềm và trải nghiệm sản phẩm tại khu triển lãm.')
), schedule AS (
  SELECT f.*, (current_date + day_offset + show_time::time)::timestamptz AS starts,
         'https://images.unsplash.com/photo-' || photo || '?auto=format&fit=crop&w=1200&q=80' AS cover
  FROM fixtures f
), inserted AS (
  INSERT INTO public.events (
    id, title, category, city, location, event_type, start_time, time, created_at,
    sale_start_time, sale_end_time, min_price, max_price, description, organizer,
    image, banner, thumbnails, highlights, rules
  )
  SELECT ('de100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
         f.title, c.id, ci.id, f.venue || ', ' || f.city, f.kind::public.event_type_enum,
         f.starts, f.show_time, now() - interval '30 days',
         CASE WHEN f.sale = 'UPCOMING' THEN now() + interval '7 days' ELSE now() - interval '21 days' END,
         f.starts - interval '1 hour', f.price,
         CASE WHEN f.kind = 'ZONE_BASED' THEN f.price * 2 ELSE f.price END,
         f.description, 'CLB ' || f.category || ' ' || f.city,
         f.cover, f.cover, ARRAY[f.cover],
         jsonb_build_array(CASE WHEN f.kind = 'ZONE_BASED' THEN 'Có khu STANDARD và VIP'
                                ELSE 'Chọn vị trí trên sơ đồ ghế' END, 'Mở cửa trước 30 phút'),
         '["Xuất trình vé khi vào cửa", "Tối đa 4 vé mỗi lần đặt"]'::jsonb
  FROM schedule f
  JOIN public.categories c ON c.name = f.category
  JOIN public.cities ci ON ci.name = f.city
  ON CONFLICT (id) DO NOTHING
  RETURNING id, event_type, min_price, max_price, created_at
)
-- Match the numbering used by the Admin API. Each event has 40 tickets.
INSERT INTO public.seats (event_id, seat_number, zone_name, price, created_at)
SELECT e.id, chr(65 + row_no) || seat_no, 'STANDARD', e.min_price, e.created_at
FROM inserted e
CROSS JOIN generate_series(0, 4) row_no
CROSS JOIN generate_series(1, 8) seat_no
WHERE e.event_type = 'SEAT_BASED'
UNION ALL
SELECT e.id, z.name || '-' || lpad(ticket_no::text, 2, '0'), z.name,
       CASE WHEN z.name = 'VIP' THEN e.max_price ELSE e.min_price END, e.created_at
FROM inserted e
CROSS JOIN (VALUES ('STANDARD', 30), ('VIP', 10)) z(name, capacity)
CROSS JOIN LATERAL generate_series(1, z.capacity) ticket_no
WHERE e.event_type = 'ZONE_BASED';

COMMIT;
