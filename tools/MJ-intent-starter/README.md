# MJ Intent Starter · Softlab

Model phân loại ý định cho hướng dẫn viên Softlab. Đây là model học từ câu gán nhãn, không phải LLM sinh câu trả lời. Tiếng Việt có dấu/không dấu và tiếng Anh dùng chung model. Chạy CPU, không API, GPU, Docker hay npm install. Chưa gắn vào website.

## Train và thử lại trên Mac

Từ thư mục giải nén (Node.js 20+):

    node train.mjs
    node --test intent.test.mjs
    node predict.mjs "vào phòng lab kiểu gì"

Mỗi dòng train.tsv hoặc test.tsv là một nhãn, một ký tự Tab, và một câu. Thêm câu khách thực sự hay hỏi vào train.tsv, rồi train lại. Giữ test.tsv riêng; không sửa ngưỡng dựa trên test nếu muốn dùng nó làm tập đánh giá độc lập. Dùng tập validation riêng để chỉnh ngưỡng, và tập test mới để nghiệm thu. Gói có sẵn model.json và evaluation.json, đều được tạo lại bởi lệnh train. Đoạn suy luận trong intent.mjs không phụ thuộc Node nên có thể import vào Vite, chỉ nạp model.json khi mở chat MJ.

## Model học gì?

Multinomial Naive Bayes học đặc trưng từ và cụm 3–4 ký tự của 7 nhóm:
- terminal_help: Terminal là gì, xem các lệnh.
- enter_room: cách vào Room 01.
- open_studio: mở màn hình Vision Studio.
- start_camera: tìm nút bật camera.
- camera_problem: webcam không hoạt động hoặc bị từ chối quyền.
- tracking_help: xem số tay, điểm mốc, FPS.
- room_offline: Room 01 khóa, offline hoặc không tải được cấu hình.

Nếu độ phủ hoặc độ chắc thấp, trả unknown. Score là điểm tương đối, không phải xác suất đã hiệu chỉnh. Cả train và test đi kèm là câu mẫu, không phải dữ liệu người dùng thật. Bản đầu đúng 20/21 câu có nhãn và từ chối 4/6 câu ngoài phạm vi; riêng câu thử thêm “đặt bàn ăn tối” bị phân nhầm. Không dùng model này để tự chạy thao tác.

## Gắn vào Softlab

Dùng intent để chọn một câu trả lời đã viết sẵn và hiển thị nút tương ứng. Chỉ chạy hành động ứng dụng hiện có sau khi khách bấm nút; không biến text người dùng thành shell command. Nếu model trả unknown, hỏi lại hoặc hiện lựa chọn. Nếu intent là room_offline, đọc trạng thái phòng từ ứng dụng để giải thích, không mô phỏng là mở được. Webcam giữ cơ chế xin quyền hiện có. Không ghi hoặc chia sẻ câu chat gốc mặc định.
