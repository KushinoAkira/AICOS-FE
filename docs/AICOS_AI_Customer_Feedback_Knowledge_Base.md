# AICOS -- Knowledge Base cho AI phân tích phản hồi khách hàng

**Tên tính năng:** AI Customer Feedback Intelligence\
**Phiên bản tài liệu:** 2.0\
**Phạm vi:** Nền tảng quản lý chuỗi quán cà phê AICOS\
**Mục tiêu:** Cung cấp kiến thức nghiệp vụ F&B có cấu trúc để hỗ trợ
PhoBERT phân tích phản hồi khách hàng, phát hiện vấn đề vận hành và tạo
báo cáo quản trị.

------------------------------------------------------------------------

## 1. Tổng quan

AICOS sử dụng PhoBERT để phân tích phản hồi bằng tiếng Việt. Hệ thống
không nên chỉ phân loại phản hồi thành tích cực, tiêu cực và trung lập.
Mục tiêu là xác định:

-   Khách hàng đang đề cập đến khía cạnh nào.
-   Cảm xúc của khách hàng đối với từng khía cạnh.
-   Vấn đề vận hành cụ thể được phản ánh.
-   Mức độ nghiêm trọng và mức độ ưu tiên xử lý.
-   Xu hướng phản hồi theo thời gian và theo chi nhánh.
-   Hành động cải thiện phù hợp với nghiệp vụ quán cà phê.

### 1.1. Nguyên tắc thiết kế

1.  **PhoBERT** chịu trách nhiệm xử lý ngôn ngữ và dự đoán nhãn theo tác
    vụ đã được huấn luyện.
2.  **Knowledge Base (KB)** cung cấp taxonomy, từ điển, kiến thức nghiệp
    vụ, ví dụ và quy tắc diễn giải.
3.  **Business Rules** chuyển kết quả phân tích thành mức độ nghiêm
    trọng, cảnh báo và đề xuất.
4.  **Backend/SQL** tính toán số liệu báo cáo. Không để mô hình sinh
    ngôn ngữ tự tạo số liệu.
5.  Mọi kết luận phải truy xuất được về feedback hoặc dữ liệu nghiệp vụ
    làm bằng chứng.
6.  Dữ liệu phải được cô lập theo tenant và phạm vi chi nhánh được phân
    quyền.

> Knowledge Base không phải là mô hình PhoBERT và không tự động thay thế
> dữ liệu huấn luyện. KB chỉ tác động đến kết quả khi được tích hợp vào
> pipeline inference, hậu xử lý hoặc quy trình huấn luyện.

## 2. Pipeline xử lý tổng thể

``` text
Customer Feedback
       |
       v
Text Preprocessing
       |
       v
PhoBERT Inference
       |
       +--> Sentiment Classification
       +--> Aspect Detection
       +--> Aspect Sentiment
       +--> Issue Classification
       |
       v
Knowledge Base & Business Rules
       |
       +--> Map domain terms
       +--> Resolve business context
       +--> Assign severity
       +--> Generate recommendations
       |
       v
Aggregation & Trend Analysis
       |
       v
Business Intelligence Report
```

### 2.1. Đầu vào

Nguồn feedback có thể gồm:

-   Đánh giá sau khi khách hoàn thành đơn hàng.
-   Bình luận hoặc góp ý trên hệ thống.
-   Khiếu nại gửi đến cửa hàng.
-   Phản hồi về trải nghiệm tại quán.
-   Phản hồi về đơn mang đi hoặc giao hàng.

Ví dụ dữ liệu:

``` json
{
  "feedback_id": "FB001",
  "tenant_id": "TENANT001",
  "branch_id": "BRANCH001",
  "customer_id": "CUS001",
  "order_id": "ORD001",
  "rating": 2,
  "content": "Nước khá ngon nhưng nhân viên phục vụ chậm, phải đợi gần 20 phút.",
  "created_at": "2026-12-05T10:30:00+07:00"
}
```

`customer_id` và `order_id` có thể null nếu feedback được gửi ẩn danh
hoặc không gắn với đơn hàng.

------------------------------------------------------------------------

## 3. Aspect Taxonomy -- Danh mục khía cạnh

Taxonomy là danh mục chuẩn hóa các khía cạnh trong trải nghiệm khách
hàng. Một feedback có thể chứa nhiều khía cạnh.

  -----------------------------------------------------------------------
  Mã                      Tên khía cạnh           Phạm vi
  ----------------------- ----------------------- -----------------------
  `PRODUCT_QUALITY`       Chất lượng đồ uống      Hương vị, độ ngọt, độ
                                                  đắng, nhiệt độ, nguyên
                                                  liệu, độ tươi

  `PRODUCT_VARIETY`       Sự đa dạng menu         Số lượng món, lựa chọn
                                                  size, topping, món theo
                                                  mùa

  `PRICE_VALUE`           Giá cả và giá trị       Giá bán, phụ thu, tính
                                                  hợp lý giữa giá và chất
                                                  lượng

  `SERVICE_QUALITY`       Chất lượng dịch vụ      Quy trình phục vụ, sự
                                                  chuyên nghiệp, khả năng
                                                  hỗ trợ

  `STAFF_ATTITUDE`        Thái độ nhân viên       Thân thiện, nhiệt tình,
                                                  tôn trọng, giao tiếp

  `WAITING_TIME`          Thời gian chờ           Thời gian đặt món, pha
                                                  chế, nhận món, thanh
                                                  toán

  `STORE_AMBIENCE`        Không gian cửa hàng     Thiết kế, ánh sáng, âm
                                                  nhạc, nhiệt độ, độ ồn

  `CLEANLINESS`           Vệ sinh                 Bàn ghế, sàn, quầy,
                                                  dụng cụ, nhà vệ sinh

  `ORDER_ACCURACY`        Độ chính xác đơn hàng   Sai món, sai size, sai
                                                  đường/đá, thiếu topping

  `PAYMENT`               Thanh toán              Tiền mặt, QR, lỗi giao
                                                  dịch, xác nhận và hoàn
                                                  tiền

  `FACILITIES`            Tiện ích                Wi-Fi, ổ cắm, điều hòa,
                                                  chỗ ngồi, nhà vệ sinh

  `DELIVERY`              Giao hàng               Thời gian giao, đóng
                                                  gói, đổ vỡ, tình trạng
                                                  sản phẩm

  `OVERALL`               Đánh giá tổng thể       Cảm nhận chung về cửa
                                                  hàng hoặc trải nghiệm
  -----------------------------------------------------------------------

### 3.1. Quy tắc gán aspect

-   Chỉ gán aspect khi nội dung có bằng chứng đề cập.
-   Một feedback có thể có nhiều aspect.
-   Không suy diễn aspect từ thông tin không đủ căn cứ.
-   Phân biệt `SERVICE_QUALITY` với `STAFF_ATTITUDE`: một phản ánh quy
    trình, một phản ánh thái độ cá nhân.
-   `PRODUCT_QUALITY` không đồng nghĩa với `PRODUCT_VARIETY`.
-   `PRICE_VALUE` nên phân biệt phản ánh giá cao với đánh giá giá không
    tương xứng chất lượng.

Ví dụ:

  Feedback                           Aspect
  ---------------------------------- -------------------
  "Cà phê rất thơm."                 `PRODUCT_QUALITY`
  "Quán ít món trà trái cây."        `PRODUCT_VARIETY`
  "Giá hơi cao so với chất lượng."   `PRICE_VALUE`
  "Nhân viên nói chuyện khó chịu."   `STAFF_ATTITUDE`
  "Đặt món xong chờ 25 phút."        `WAITING_TIME`
  "Bàn còn nhiều vết bẩn."           `CLEANLINESS`

------------------------------------------------------------------------

## 4. Sentiment Knowledge -- Phân loại cảm xúc

### 4.1. Nhãn cảm xúc

  Nhãn         Ý nghĩa     Ví dụ
  ------------ ----------- --------------------------------------
  `POSITIVE`   Tích cực    "Cà phê thơm, nhân viên nhiệt tình."
  `NEGATIVE`   Tiêu cực    "Đợi 30 phút vẫn chưa có nước."
  `NEUTRAL`    Trung lập   "Quán có bán cà phê và trà sữa."
  `MIXED`      Kết hợp     "Nước ngon nhưng phục vụ chậm."

**Lưu ý triển khai:** Nếu PhoBERT hiện chỉ được huấn luyện với ba nhãn
`POSITIVE`, `NEGATIVE`, `NEUTRAL`, hãy giữ nguyên ba nhãn ở đầu ra
model. `MIXED` có thể được tạo ở tầng nghiệp vụ bằng cách tổng hợp
polarity của nhiều aspect, không được mặc định rằng model đã học nhãn
thứ tư.

### 4.2. Aspect-level sentiment

Sentiment cần được xác định theo từng aspect, không chỉ theo toàn bộ
câu.

Ví dụ:

> "Nước khá ngon nhưng nhân viên phục vụ chậm, phải đợi gần 20 phút."

Kết quả mong muốn:

-   `PRODUCT_QUALITY`: `POSITIVE`
-   `WAITING_TIME`: `NEGATIVE`
-   Overall: `MIXED`

### 4.3. Quy tắc ngữ nghĩa

Hệ thống cần lưu ý:

-   **Phủ định:** không ngon, không sạch, chẳng nhiệt tình.
-   **Đối lập:** nhưng, tuy nhiên, mặc dù, song.
-   **So sánh:** ngon hơn, đắt hơn, kém hơn lần trước.
-   **Mức độ:** hơi, khá, rất, cực kỳ, vô cùng.
-   **Mỉa mai:** "Phục vụ nhanh ghê, đợi có 40 phút thôi."
-   **Ngữ cảnh:** "Quán đông" không mặc định là tiêu cực.
-   **Tiếng lóng:** "nước cuốn", "quán chill", "nhân viên cọc", "giá
    chát".
-   **Đánh giá ngắn:** "ổn", "tạm", "10 điểm", "không quay lại".

Không dùng từ khóa đơn lẻ làm kết luận sentiment tuyệt đối. Cần xét ngữ
cảnh và phạm vi mà từ đó bổ nghĩa.

------------------------------------------------------------------------

## 5. Domain Dictionary -- Từ điển nghiệp vụ

Từ điển hỗ trợ nhận diện cách khách hàng diễn đạt trong ngữ cảnh quán cà
phê.

  ---------------------------------------------------------------------
  Nhóm                               Từ khóa/cách diễn đạt tham khảo
  ---------------------------------- ----------------------------------
  Khen đồ uống                       ngon, thơm, béo, đậm vị, vừa
                                     miệng, chuẩn vị

  Chê đồ uống                        dở, nhạt, đắng, chua, ngọt gắt,
                                     loãng, nguội

  Khen nhân viên                     nhiệt tình, thân thiện, dễ thương,
                                     chu đáo

  Chê nhân viên                      thái độ, khó chịu, cọc, lơ khách,
                                     thiếu chuyên nghiệp

  Khen không gian                    chill, thoáng, đẹp, yên tĩnh, sạch
                                     sẽ

  Chê không gian                     nóng, bí, ồn, chật, bẩn, có mùi

  Chê giá                            mắc, đắt, chát, không đáng tiền

  Chê thời gian                      lâu, đợi mãi, chờ quá lâu, phục vụ
                                     chậm

  Lỗi đơn hàng                       nhầm món, thiếu món, sai topping,
                                     sai size

  Khen tiện ích                      Wi-Fi mạnh, nhiều ổ cắm, máy lạnh
                                     tốt
  ---------------------------------------------------------------------

### 5.1. Quy tắc sử dụng từ điển

-   Từ điển chỉ là tín hiệu hỗ trợ, không thay thế mô hình ngữ cảnh.
-   Lưu từ đồng nghĩa, biến thể viết và tiếng lóng.
-   Không xóa từ phủ định trong preprocessing.
-   Không tự động sửa mọi từ viết tắt nếu có thể làm thay đổi ý nghĩa.
-   Từ khóa cần gắn với aspect và ngữ cảnh phù hợp.
-   Cho phép bổ sung từ vựng riêng của từng tenant.

### 5.2. Ví dụ dễ nhầm

  ---------------------------------------------------------------------
  Feedback                           Diễn giải đúng
  ---------------------------------- ----------------------------------
  "Giá hơi cao nhưng chất lượng xứng Giá có sắc thái tiêu cực; đánh giá
  đáng."                             giá trị tổng thể có thể tích cực

  "Không quá ngọt, rất hợp khẩu vị." Tích cực

  "Quán đông nhưng nhân viên vẫn     Tích cực về tốc độ phục vụ
  phục vụ nhanh."                    

  "Đồ uống ngon nhưng nhân viên quá  Hai aspect có polarity trái ngược
  thái độ."                          

  "Phục vụ nhanh ghê, đợi có 40 phút Có thể là mỉa mai; cần model/ngữ
  thôi."                             cảnh xử lý
  ---------------------------------------------------------------------

------------------------------------------------------------------------

## 6. Severity -- Mức độ nghiêm trọng

Severity phản ánh mức độ cần ưu tiên xử lý của vấn đề, không đồng nhất
với sentiment.

  -----------------------------------------------------------------------
  Mức               Mã                Ý nghĩa           Ví dụ
  ----------------- ----------------- ----------------- -----------------
  1                 `LOW`             Góp ý nhỏ, ít ảnh Đồ uống hơi ngọt
                                      hưởng             

  2                 `MEDIUM`          Trải nghiệm bị    Nhân viên chưa
                                      ảnh hưởng nhưng   nhiệt tình
                                      chưa khẩn cấp     

  3                 `HIGH`            Ảnh hưởng đáng kể Chờ quá lâu, giao
                                      đến trải nghiệm   nhầm món
                                      hoặc đơn hàng     

  4                 `CRITICAL`        Nguy cơ an toàn,  Nghi ngờ dị vật
                                      sức khỏe hoặc sự  hoặc mất an toàn
                                      cố nghiêm trọng   thực phẩm
  -----------------------------------------------------------------------

### 6.1. Quy tắc xác định severity

-   Không xác định severity chỉ bằng sentiment score.
-   Cần xét loại sự cố, nội dung bằng chứng, mức độ ảnh hưởng và quy
    định vận hành.
-   Các phản ánh liên quan sức khỏe, dị vật, vệ sinh an toàn thực phẩm
    phải được đưa vào luồng kiểm tra ưu tiên.
-   `CRITICAL` cần chuyển người có trách nhiệm xác minh; không để AI tự
    kết luận sự cố đã được xác nhận.
-   Severity có thể được người quản lý điều chỉnh và cần lưu lịch sử
    điều chỉnh.

------------------------------------------------------------------------

## 7. Operational Issues -- Danh mục vấn đề vận hành

  Mã        Vấn đề                               Aspect liên quan
  --------- ------------------------------------ --------------------------
  `OP001`   Pha chế sai công thức                `PRODUCT_QUALITY`
  `OP002`   Nguyên liệu không đảm bảo            `PRODUCT_QUALITY`
  `OP003`   Hết món ngoài dự kiến                `PRODUCT_VARIETY`
  `OP004`   Giá hiển thị không chính xác         `PRICE_VALUE`, `PAYMENT`
  `OP005`   Thời gian phục vụ chậm               `WAITING_TIME`
  `OP006`   Nhân viên có thái độ không phù hợp   `STAFF_ATTITUDE`
  `OP007`   Không gian không sạch                `CLEANLINESS`
  `OP008`   Sai hoặc thiếu món                   `ORDER_ACCURACY`
  `OP009`   Lỗi thanh toán                       `PAYMENT`
  `OP010`   Thiết bị hoặc tiện ích bị hỏng       `FACILITIES`
  `OP011`   Giao hàng chậm hoặc đổ vỡ            `DELIVERY`
  `OP012`   Không xử lý khiếu nại                `SERVICE_QUALITY`

Một feedback có thể liên quan nhiều issue. Chỉ gán issue khi có bằng
chứng đủ rõ; nếu chưa đủ căn cứ, có thể gán trạng thái cần xác minh thay
vì kết luận.

------------------------------------------------------------------------

## 8. Quy tắc ngữ cảnh và nghiệp vụ F&B

### 8.1. Phủ định

Ví dụ:

-   "Không ngon" → polarity tiêu cực đối với chất lượng.
-   "Không quá ngọt" → không được hiểu máy móc là tiêu cực.
-   "Không phải đợi lâu" → không phải phản ánh chờ lâu.

### 8.2. Đối lập

Ví dụ:

-   "Nước ngon nhưng giá cao."
-   "Quán đẹp tuy nhiên hơi ồn."
-   "Nhân viên thân thiện nhưng ra món chậm."

Phân tích từng mệnh đề theo aspect tương ứng.

### 8.3. So sánh theo thời gian

Ví dụ:

-   "Lần này pha ngon hơn lần trước."
-   "Dạo gần đây phục vụ chậm hơn."
-   "Chất lượng không còn như trước."

Chỉ kết luận xu hướng nếu có dữ liệu lịch sử phù hợp. Một câu so sánh
đơn lẻ là nhận định của khách hàng, không tự nó chứng minh xu hướng toàn
chi nhánh.

### 8.4. Mỉa mai và cảm xúc ngầm

Ví dụ:

-   "Đợi có 40 phút thôi, nhanh thật."
-   "Giá này đúng là quá hời."

Các trường hợp này cần được đánh dấu có khả năng mỉa mai hoặc confidence
thấp nếu model chưa được huấn luyện đủ.

### 8.5. Không suy diễn

-   "Quán đông" không đồng nghĩa phục vụ chậm.
-   "Quán vắng" không đồng nghĩa chất lượng kém.
-   "Nước lạ" không mặc định là tiêu cực.
-   "Giá cao" không mặc định đồng nghĩa khách không hài lòng tổng thể.
-   Không suy luận nguyên nhân vận hành nếu feedback không cung cấp bằng
    chứng.

------------------------------------------------------------------------

## 9. Multi-tenant Knowledge Base

AICOS phục vụ nhiều thương hiệu và nhiều chi nhánh. KB cần chia thành ba
phạm vi:

  ---------------------------------------------------------------------
  Phạm vi                            Nội dung
  ---------------------------------- ----------------------------------
  Global                             Taxonomy, từ điển F&B và quy tắc
                                     chung

  Tenant                             Tên thương hiệu, menu, tên món,
                                     thuật ngữ và chính sách riêng

  Branch                             Ngữ cảnh chi nhánh và thông tin
                                     vận hành được phép sử dụng
  ---------------------------------------------------------------------

### 9.1. Quy tắc phân quyền dữ liệu

1.  Feedback phải được gắn với `tenant_id` chính xác.
2.  Phân tích chỉ được truy xuất KB global và KB của tenant tương ứng.
3.  Dữ liệu branch chỉ được sử dụng khi branch thuộc tenant đó.
4.  Manager chỉ được xem báo cáo của các chi nhánh được phân quyền.
5.  Không dùng menu hoặc từ điển riêng của tenant A để diễn giải
    feedback tenant B.
6.  Mọi truy vấn tổng hợp phải có điều kiện tenant và phạm vi branch phù
    hợp.
7.  Không đưa thông tin nhận dạng khách hàng không cần thiết vào model
    input hoặc báo cáo.

Ví dụ: Hai thương hiệu cùng bán Matcha Latte nhưng có tên món, thành
phần và cách gọi khác nhau. Hệ thống chỉ đối chiếu feedback với menu
thuộc tenant và branch tương ứng, không tự suy ra công thức độc quyền.

------------------------------------------------------------------------

## 10. Recommendation Knowledge -- Đề xuất hành động

  ---------------------------------------------------------------------
  Vấn đề phát hiện                   Đề xuất
  ---------------------------------- ----------------------------------
  Đồ uống bị chê quá ngọt            Kiểm tra định lượng đường và tùy
                                     chọn mức đường

  Đồ uống bị chê nhạt                Kiểm tra tỷ lệ nguyên liệu và quy
                                     trình pha chế

  Khách chờ lâu                      Kiểm tra thời gian xử lý đơn và
                                     năng lực pha chế

  Sai món nhiều lần                  Kiểm tra quy trình xác nhận và
                                     chuyển đơn

  Nhân viên bị phản ánh thái độ      Kiểm tra quy trình phục vụ và đào
                                     tạo

  Không gian nóng                    Kiểm tra điều hòa và thông gió

  Bàn ghế không sạch                 Rà soát tần suất kiểm tra vệ sinh

  Giá bị phản ánh cao                Đánh giá tương quan giá bán và
                                     chất lượng

  Wi-Fi thường xuyên lỗi             Kiểm tra thiết bị mạng

  Dị vật trong đồ uống               Chuyển cảnh báo khẩn cấp và yêu
                                     cầu kiểm tra an toàn thực phẩm
  ---------------------------------------------------------------------

### 10.1. Nguyên tắc đề xuất

-   AI chỉ đề xuất, không tự thay đổi giá, công thức, menu hoặc lịch
    nhân viên.
-   Mỗi đề xuất cần kèm feedback hoặc thống kê làm căn cứ.
-   Đề xuất cần phù hợp với phạm vi quyền của người xem.
-   Vấn đề nghiêm trọng phải chuyển người phụ trách xác minh.
-   Tần suất phản ánh cao là tín hiệu cần kiểm tra, không phải bằng
    chứng chắc chắn về nguyên nhân.

------------------------------------------------------------------------

## 11. Báo cáo và chỉ số phân tích

### 11.1. Cấu trúc báo cáo

Báo cáo nên gồm:

1.  Thông tin kỳ báo cáo, tenant và branch.
2.  Tổng số feedback hợp lệ.
3.  Tỷ lệ Positive, Negative và Neutral.
4.  Phân bố sentiment theo aspect.
5.  Các issue được nhắc đến nhiều nhất.
6.  Xu hướng theo ngày/tuần/tháng.
7.  So sánh chi nhánh nếu người dùng có quyền.
8.  Các feedback tiêu biểu làm bằng chứng.
9.  Cảnh báo cần xác minh.
10. Đề xuất cải thiện.

### 11.2. Các chỉ số

  ---------------------------------------------------------------------
  Chỉ số                             Cách tính/ý nghĩa
  ---------------------------------- ----------------------------------
  `Total Feedback`                   Tổng feedback hợp lệ trong kỳ

  `Positive Rate`                    Số feedback positive / tổng
                                     feedback × 100%

  `Negative Rate`                    Số feedback negative / tổng
                                     feedback × 100%

  `Neutral Rate`                     Số feedback neutral / tổng
                                     feedback × 100%

  `Aspect Frequency`                 Số feedback đề cập từng aspect

  `Aspect Negative Rate`             Feedback negative của aspect /
                                     feedback có aspect đó

  `Issue Frequency`                  Số lần từng issue được phản ánh

  `Sentiment Trend`                  Biến động sentiment theo thời gian

  `Branch Comparison`                So sánh chỉ số giữa các chi nhánh

  `Recurring Issues`                 Vấn đề xuất hiện lặp lại trong kỳ
  ---------------------------------------------------------------------

**Lưu ý tính toán:**

-   Một feedback có thể có nhiều aspect nên tổng lượt aspect có thể lớn
    hơn tổng feedback.
-   Mẫu số của `Aspect Negative Rate` là số feedback có đề cập aspect
    đó, không phải tổng feedback toàn hệ thống.
-   Khi so sánh chi nhánh, cần hiển thị cả số lượng và tỷ lệ để tránh
    sai lệch do quy mô feedback khác nhau.
-   Chỉ so sánh các kỳ có phạm vi và điều kiện dữ liệu phù hợp.
-   Cần quy định rõ cách xử lý feedback trùng lặp, feedback bị ẩn và
    feedback không hợp lệ.

### 11.3. Ví dụ báo cáo minh họa

> **Dữ liệu dưới đây hoàn toàn giả lập.**

-   Tổng phản hồi: 250.
-   Positive: 78%.
-   Negative: 14%.
-   Neutral: 8%.
-   Thời gian chờ: 18 phản hồi tiêu cực.
-   Giá đồ uống: 12 phản hồi tiêu cực.
-   Thái độ nhân viên: 9 phản hồi tiêu cực.

**Nhận định mẫu:** Chi nhánh có tỷ lệ phản hồi tích cực tương đối cao.
Tuy nhiên, thời gian chờ là vấn đề tiêu cực được nhắc đến nhiều nhất
trong kỳ. Quản lý nên kiểm tra thời gian xử lý đơn và điều phối pha chế
vào khung giờ cao điểm. Đây là đề xuất cần được đối chiếu với dữ liệu
đơn hàng và vận hành thực tế.

------------------------------------------------------------------------

## 12. Preprocessing tiếng Việt

Các bước đề xuất:

1.  Chuẩn hóa Unicode về NFC.
2.  Loại bỏ HTML và nội dung không cần thiết.
3.  Chuẩn hóa khoảng trắng.
4.  Xử lý URL, emoji và ký tự lặp có kiểm soát.
5.  Giữ từ phủ định, từ chỉ mức độ và dấu câu có ý nghĩa.
6.  Xử lý tiếng lóng và lỗi chính tả theo quy tắc có kiểm tra.
7.  Tokenize bằng tokenizer tương thích chính xác với checkpoint PhoBERT
    đang sử dụng.

Ví dụ:

  ---------------------------------------------------------------------
  Raw feedback                       Cách xử lý
  ---------------------------------- ----------------------------------
  `NƯỚC NGONNNN!!!`                  Giữ sắc thái nhấn mạnh; có thể
                                     chuẩn hóa chữ hoa nhưng không xóa
                                     dấu câu

  `nhân viên k nhiệt tình`           Có thể chuẩn hóa `k` thành `không`
                                     nếu quy tắc được xác nhận

  `Quán đẹp, chill quá 😍`           Giữ emoji nếu pipeline hỗ trợ

  `đợi lâu vãi`                      Giữ từ khẩu ngữ để model học ngữ
                                     cảnh
  ---------------------------------------------------------------------

Không xóa toàn bộ emoji, dấu chấm than hoặc từ lặp. Không loại bỏ từ phủ
định. Tránh sửa câu quá mạnh khiến nội dung gốc bị thay đổi.

------------------------------------------------------------------------

## 13. Thiết kế tác vụ PhoBERT

Không nhất thiết phải dùng một model cho tất cả tác vụ.

  ---------------------------------------------------------------------
  Tác vụ                             Đầu ra
  ---------------------------------- ----------------------------------
  Sentiment Classification           Positive / Negative / Neutral

  Aspect Detection                   Danh sách aspect được đề cập

  Aspect Sentiment                   Polarity tương ứng từng aspect

  Issue Classification               Mã issue nghiệp vụ

  Emotion Detection                  Hài lòng, thất vọng, tức giận...
                                     (giai đoạn mở rộng)
  ---------------------------------------------------------------------

### 13.1. Cấu hình triển khai gợi ý

-   Model sentiment: phân loại cảm xúc tổng thể.
-   Model ABSA: phát hiện aspect và polarity theo aspect.
-   Model issue: phân loại vấn đề nghiệp vụ.
-   Business Rules: ánh xạ issue, severity và recommendation.
-   Emotion detection: có thể triển khai sau khi có dữ liệu gán nhãn đủ
    tốt.

Nếu dùng một mô hình multi-task hoặc một mô hình sequence-labeling thay
cho nhiều model riêng, cần đánh giá theo dữ liệu thực tế và năng lực
triển khai.

### 13.2. Output schema đề xuất

``` json
{
  "feedback_id": "FB001",
  "overall_sentiment": "MIXED",
  "aspects": [
    {
      "aspect": "PRODUCT_QUALITY",
      "sentiment": "POSITIVE",
      "evidence": "Nước khá ngon",
      "confidence": 0.94
    },
    {
      "aspect": "WAITING_TIME",
      "sentiment": "NEGATIVE",
      "evidence": "phục vụ chậm, phải đợi gần 20 phút",
      "confidence": 0.91
    }
  ],
  "issues": [
    {
      "issue_code": "OP005",
      "severity": "HIGH",
      "evidence": "phải đợi gần 20 phút",
      "requires_human_review": false
    }
  ],
  "model_version": "phobert-absa-v1",
  "kb_version": "aicos-fnb-kb-v1"
}
```

Đây là schema minh họa. Các confidence score phải do model thực tế trả
về và được hiệu chỉnh; không sử dụng các giá trị ví dụ như ngưỡng mặc
định.

------------------------------------------------------------------------

## 14. Database Design -- Các bảng Knowledge Base

Khuyến nghị lưu KB dưới dạng dữ liệu có cấu trúc trong PostgreSQL thay
vì chỉ lưu một file văn bản dài.

  ----------------------------------------------------------------------
  Bảng                     Chức năng              Trường dữ liệu gợi ý
  ------------------------ ---------------------- ----------------------
  `KB_Categories`          Danh mục aspect        `id`, `code`, `name`,
                                                  `description`, `scope`

  `KB_Keywords`            Từ khóa, từ đồng nghĩa `id`, `category_id`,
                                                  `keyword`,
                                                  `keyword_type`,
                                                  `language`

  `KB_Issues`              Danh mục vấn đề        `id`, `code`, `name`,
                                                  `description`,
                                                  `default_severity`

  `KB_Rules`               Quy tắc phân tích      `id`, `rule_code`,
                                                  `condition`, `action`,
                                                  `priority`

  `KB_Recommendations`     Đề xuất hành động      `id`, `issue_id`,
                                                  `recommendation`,
                                                  `priority`

  `KB_Examples`            Feedback mẫu đã gán    `id`, `text`,
                           nhãn                   `labels`,
                                                  `review_status`

  `KB_Tenant_Dictionary`   Từ điển riêng tenant   `id`, `tenant_id`,
                                                  `term`,
                                                  `mapped_entity_id`

  `AI_Analysis_Results`    Kết quả phân tích      `id`, `feedback_id`,
                                                  `model_version`,
                                                  `kb_version`,
                                                  `result_json`

  `AI_Reports`             Báo cáo tổng hợp       `id`, `tenant_id`,
                                                  `branch_id`,
                                                  `period_start`,
                                                  `period_end`,
                                                  `report_json`
  ----------------------------------------------------------------------

### 14.1. Ví dụ bản ghi KB

``` json
{
  "category_code": "WAITING_TIME",
  "category_name": "Thời gian chờ",
  "description": "Phản ánh thời gian khách phải chờ để nhận đồ uống hoặc dịch vụ.",
  "keywords": [
    "đợi lâu",
    "chờ lâu",
    "phục vụ chậm",
    "ra món lâu",
    "20 phút chưa có nước"
  ],
  "related_issues": [
    "OP005"
  ],
  "recommendations": [
    "Kiểm tra thời gian pha chế",
    "Kiểm tra quy trình xử lý đơn",
    "Đánh giá năng lực phục vụ giờ cao điểm"
  ]
}
```

### 14.2. Quản lý phiên bản

Cần versioning cho:

-   Model PhoBERT.
-   Tokenizer và preprocessing.
-   Taxonomy.
-   Domain Dictionary.
-   Business Rules.
-   Recommendation Rules.

Kết quả phân tích cần lưu `model_version`, `kb_version` và thời điểm
phân tích để có thể kiểm tra, so sánh hoặc chạy lại khi cần.

------------------------------------------------------------------------

## 15. API tích hợp AICOS

  Method   Endpoint                     Chức năng
  -------- ---------------------------- ---------------------------
  `POST`   `/api/ai/feedback/analyze`   Gửi feedback để phân tích
  `GET`    `/api/ai/feedback/summary`   Thống kê sentiment
  `GET`    `/api/ai/feedback/aspects`   Thống kê theo aspect
  `GET`    `/api/ai/feedback/issues`    Danh sách vấn đề
  `GET`    `/api/ai/feedback/trends`    Xu hướng feedback
  `GET`    `/api/ai/reports`            Danh sách báo cáo
  `GET`    `/api/ai/reports/{id}`       Chi tiết báo cáo
  `GET`    `/api/ai/recommendations`    Đề xuất cải thiện

Các API phải kiểm tra tenant và branch authorization ở backend. Không
tin `tenant_id` hoặc `branch_id` do client tự gửi nếu chưa được xác thực
với danh tính và quyền truy cập.

### 15.1. Phân chia trách nhiệm

  ---------------------------------------------------------------------
  Thành phần                         Trách nhiệm
  ---------------------------------- ----------------------------------
  React                              Dashboard, biểu đồ, báo cáo, danh
                                     sách feedback

  ASP.NET Core Web API               Authentication, authorization,
                                     tenant isolation, nghiệp vụ,
                                     report API

  Python AI Service                  PhoBERT inference, preprocessing,
                                     phân tích

  Knowledge Base Engine              Tra cứu taxonomy, từ điển, quy tắc

  PostgreSQL                         Feedback, KB, kết quả và báo cáo

  Redis                              Cache, queue hoặc trạng thái job
                                     nếu cần
  ---------------------------------------------------------------------

Khuyến nghị tách AI Service bằng Python để quản lý PyTorch,
Transformers, tokenizer và phiên bản model độc lập với ASP.NET Core.

------------------------------------------------------------------------

## 16. Chất lượng mô hình và đánh giá

### 16.1. Metrics

  Metric             Mục đích
  ------------------ ---------------------------------------------
  Accuracy           Tỷ lệ dự đoán đúng tổng thể
  Precision          Mức độ chính xác của dự đoán từng lớp
  Recall             Khả năng phát hiện các trường hợp thuộc lớp
  Macro-F1           Đánh giá cân bằng giữa các lớp
  Confusion Matrix   Xem các cặp nhãn thường bị nhầm

Không chỉ đánh giá Accuracy, đặc biệt khi dữ liệu
Positive/Negative/Neutral mất cân bằng.

### 16.2. Bộ dữ liệu

Nguồn dữ liệu có thể gồm:

1.  VLSP2018 ABSA Restaurant để tham khảo taxonomy và phương pháp gán
    nhãn.
2.  Feedback thực tế từ AICOS đã được phép sử dụng và xử lý phù hợp.
3.  Dữ liệu tự xây dựng cho nghiệp vụ quán cà phê.
4.  Các trường hợp khó được nhân sự có hiểu biết nghiệp vụ kiểm tra và
    gán nhãn.

Dữ liệu nhà hàng không hoàn toàn đại diện cho quán cà phê. Cần bổ sung
các trường hợp về cà phê, trà, topping, đường, đá, size, QR ordering,
mang đi và trải nghiệm tại quán.

### 16.3. Các nhóm test cần có

-   Feedback ngắn và thiếu chủ ngữ.
-   Tiếng lóng, viết tắt và lỗi chính tả.
-   Câu phủ định.
-   Câu có nhiều aspect.
-   Câu có polarity trái ngược.
-   Câu mỉa mai.
-   Feedback có nội dung nhạy cảm về an toàn thực phẩm.
-   Feedback không đủ thông tin để kết luận.
-   Feedback có tên món riêng theo từng tenant.

------------------------------------------------------------------------

## 17. Quy tắc an toàn và độ tin cậy

1.  **Confidence threshold:** Nếu confidence thấp hơn ngưỡng đã hiệu
    chỉnh trên validation set, đánh dấu cần xem xét.
2.  **Evidence-based reporting:** Nhận định phải có feedback hoặc thống
    kê làm bằng chứng.
3.  **Duplicate detection:** Phát hiện feedback trùng để tránh đếm lặp;
    cần quy định rõ cách xử lý.
4.  **Time-based comparison:** So sánh các kỳ có phạm vi và điều kiện dữ
    liệu tương đương.
5.  **Human verification:** Cho phép quản lý xác nhận hoặc điều chỉnh
    nhãn.
6.  **Model versioning:** Lưu phiên bản model, KB và preprocessing.
7.  **Privacy:** Chỉ xử lý dữ liệu cá nhân cần thiết; hạn chế đưa thông
    tin nhận dạng vào báo cáo.
8.  **Critical issue escalation:** Các phản ánh về sức khỏe hoặc an toàn
    thực phẩm cần chuyển người có trách nhiệm xác minh.
9.  **No unsupported causality:** Không khẳng định nguyên nhân vận hành
    nếu dữ liệu chỉ cho thấy sự tương quan hoặc phản ánh của khách hàng.
10. **Tenant isolation:** Không để dữ liệu, menu hoặc từ điển của tenant
    khác tham gia phân tích.

------------------------------------------------------------------------

## 18. Lộ trình triển khai

### Giai đoạn 1 -- Core Feedback Intelligence

-   Phân loại Positive / Negative / Neutral.
-   Phân tích 8--12 aspect.
-   Xây dựng Domain Dictionary.
-   Thống kê sentiment và issue.
-   Dashboard theo chi nhánh.
-   Lưu kết quả và phiên bản model/KB.

### Giai đoạn 2 -- Operational Intelligence

-   Phân loại severity.
-   Phát hiện vấn đề lặp lại.
-   Phân tích xu hướng theo thời gian.
-   Đề xuất hành động cải thiện.
-   Cho phép quản lý xác nhận kết quả.

### Giai đoạn 3 -- Advanced AI Analytics

-   Emotion Detection.
-   Phát hiện bất thường.
-   Phân tích mối liên hệ giữa các khía cạnh.
-   So sánh vận hành giữa các chi nhánh.
-   Sinh Executive Summary có dẫn chứng.

------------------------------------------------------------------------

## 19. Checklist nghiệm thu

### Dữ liệu và Knowledge Base

-   [ ] Có taxonomy aspect được thống nhất.
-   [ ] Có định nghĩa cho từng aspect và issue.
-   [ ] Có từ điển tiếng Việt và biến thể khẩu ngữ.
-   [ ] Có ví dụ positive, negative, neutral và mixed.
-   [ ] Có quy tắc phủ định, đối lập và mỉa mai.
-   [ ] Có KB global, tenant và branch phù hợp.
-   [ ] Có versioning cho KB.

### Model và phân tích

-   [ ] PhoBERT dùng đúng tokenizer/checkpoint.
-   [ ] Có đánh giá Precision, Recall, Macro-F1.
-   [ ] Có kiểm tra feedback nhiều aspect.
-   [ ] Có confidence và cơ chế review.
-   [ ] Có lưu model version và kết quả inference.

### Báo cáo

-   [ ] Có tổng số feedback và phân bố sentiment.
-   [ ] Có thống kê theo aspect.
-   [ ] Có thống kê issue và severity.
-   [ ] Có lọc theo thời gian và chi nhánh.
-   [ ] Có bằng chứng feedback cho nhận định.
-   [ ] Số liệu được tính từ backend/SQL, không do AI tự tạo.

### Bảo mật và vận hành

-   [ ] Tenant isolation được kiểm tra ở backend.
-   [ ] Branch authorization được áp dụng.
-   [ ] Không rò rỉ menu/từ điển giữa tenant.
-   [ ] Có cơ chế xử lý lỗi AI Service.
-   [ ] Có log và khả năng truy vết kết quả.
-   [ ] Critical issue có luồng chuyển người phụ trách.

------------------------------------------------------------------------

## 20. Tài liệu tham khảo

Các tài liệu dưới đây dùng để tham khảo mô hình ngôn ngữ tiếng Việt và
bài toán Aspect-Based Sentiment Analysis (ABSA). Cần kiểm tra phiên bản,
giấy phép và điều kiện sử dụng dataset/model trước khi tích hợp vào sản
phẩm.

1.  **PhoBERT: Pre-trained Language Models for Vietnamese** -- bài báo
    giới thiệu PhoBERT:\
    https://aclanthology.org/2020.findings-emnlp.92/

2.  **VLSP -- Vietnamese Language and Speech Processing** -- tham khảo
    tài nguyên và bài toán xử lý ngôn ngữ tiếng Việt:\
    https://vlsp.org.vn/

3.  **PhoBERT trên Hugging Face** -- tham khảo checkpoint và tài liệu
    model:\
    https://huggingface.co/models?search=PhoBERT

4.  **ABSA trên Hugging Face** -- tham khảo các model/dataset
    Aspect-Based Sentiment Analysis:\
    https://huggingface.co/models?search=ABSA

------------------------------------------------------------------------

## 21. Kết luận

Knowledge Base của AICOS nên tập trung vào bốn thành phần:

  Thành phần                 Vai trò
  -------------------------- ----------------------------
  Domain Knowledge           Hiểu nghiệp vụ quán cà phê
  Sentiment Knowledge        Hiểu cảm xúc khách hàng
  Operational Knowledge      Hiểu vấn đề vận hành
  Recommendation Knowledge   Đề xuất hướng cải thiện

Định hướng kỹ thuật nên ưu tiên **Aspect-Based Sentiment Analysis
(ABSA)** thay vì chỉ phân loại sentiment tổng thể. Cửa hàng trưởng cần
biết khách không hài lòng vì đồ uống, giá cả, thời gian chờ hay thái độ
nhân viên; đồng thời cần thấy bằng chứng và đề xuất có thể kiểm tra.

Knowledge Base cần được duy trì như một bộ dữ liệu nghiệp vụ có cấu
trúc, có phiên bản, có kiểm duyệt và có phạm vi tenant rõ ràng. Đây là
nền tảng để tính năng phân tích feedback trở thành công cụ hỗ trợ quản
lý vận hành thay vì chỉ là dashboard thống kê cảm xúc.

------------------------------------------------------------------------

## 22. Evidence-Based Classification & False Positive Prevention

Phần này quy định cơ chế kiểm chứng bằng chứng nhằm hạn chế việc PhoBERT
hoặc Knowledge Base gán sai aspect, sentiment, operational issue và
severity. Đây là lớp kiểm soát bắt buộc trước khi kết quả được đưa vào
báo cáo quản trị.

### 22.1. Nguyên tắc Evidence First

Mọi kết luận phải có bằng chứng trực tiếp từ nội dung feedback.

-   Chỉ gán aspect khi có từ, cụm từ hoặc mệnh đề thể hiện rõ khía cạnh
    đó.
-   Mỗi aspect phải lưu đoạn `evidence` trích từ nguyên văn feedback.
-   Không tạo operational issue chỉ dựa trên từ khóa xuất hiện riêng lẻ.
-   Không suy diễn nguyên nhân vận hành từ cảm xúc hoặc nhận xét chung.
-   Nếu không có bằng chứng phù hợp, sử dụng `NONE` hoặc `NEEDS_REVIEW`.
-   Không được tự tạo evidence, diễn giải lại thành câu có nghĩa mạnh
    hơn nội dung khách hàng thực sự viết.

Ví dụ:

  -----------------------------------------------------------------------
  Feedback                            Kết quả hợp lệ
  ----------------------------------- -----------------------------------
  "Giá hợp lý, sẽ giới thiệu bạn bè." `PRICE_VALUE / POSITIVE`; không có
                                      operational issue

  "Không gian không sạch, bàn còn vết `CLEANLINESS / NEGATIVE`; có thể
  bẩn."                               xem xét `OP007`

  "Quán đông nhưng phục vụ nhanh."    `WAITING_TIME / POSITIVE`; không
                                      tạo issue chờ lâu

  "Quán đông."                        Chỉ ghi nhận bối cảnh nếu cần;
                                      không tự gán
                                      `WAITING_TIME / NEGATIVE`

  "Cho hơi lâu nhưng chất lượng tốt." `WAITING_TIME / NEGATIVE` và
                                      `PRODUCT_QUALITY / POSITIVE`
  -----------------------------------------------------------------------

### 22.2. Phân tích theo mệnh đề (Clause-Level Analysis)

Không phân loại toàn bộ feedback bằng một sentiment duy nhất khi câu
chứa nhiều nhận xét.

Quy trình:

1.  Tách feedback thành các mệnh đề có ý nghĩa.
2.  Xác định aspect được đề cập trong từng mệnh đề.
3.  Xác định sentiment hướng đến đúng aspect.
4.  Ghi lại evidence nguyên văn cho từng kết quả.
5.  Tổng hợp sentiment toàn feedback sau khi hoàn tất phân tích aspect.

Các từ nối cần chú ý gồm: `nhưng`, `tuy nhiên`, `mặc dù`, `song`, `còn`,
`và`, `vì`, `nên`. Không mặc định mọi mệnh đề sau từ `nhưng` đều tiêu
cực; phải xét nội dung thực tế.

Ví dụ:

Feedback: "Cho hơi lâu nhưng chất lượng tốt. Phục vụ nhanh, sẽ quay
lại."

  -------------------------------------------------------------------------
  Evidence          Aspect              Sentiment         Ghi chú
  ----------------- ------------------- ----------------- -----------------
  "Cho hơi lâu"     `WAITING_TIME`      `NEGATIVE`        Phàn nàn nhẹ về
                                                          thời gian chờ

  "chất lượng tốt"  `PRODUCT_QUALITY`   `POSITIVE`        Đánh giá tích cực
                                                          về chất lượng

  "Phục vụ nhanh"   `WAITING_TIME` hoặc `POSITIVE`        Chọn aspect theo
                    `SERVICE_QUALITY`                     taxonomy và cách
                                                          gán thống nhất
                                                          của dự án

  "sẽ quay lại"     `OVERALL`           `POSITIVE`        Ý định quay lại
                                                          là tín hiệu tích
                                                          cực tổng thể
  -------------------------------------------------------------------------

Kết quả tổng hợp không được xóa bỏ mệnh đề tiêu cực hoặc biến phản hồi
thành một vấn đề vận hành nghiêm trọng. Chỉ ghi nhận một góp ý nhẹ về
thời gian chờ; chưa đủ dữ liệu để kết luận thiếu nhân sự, quá tải hoặc
năng lực pha chế không đáp ứng.

### 22.3. Quy tắc ánh xạ Operational Issue

Operational Issue là kết luận nghiệp vụ cụ thể, vì vậy điều kiện gán
phải chặt hơn điều kiện gán aspect.

Một issue chỉ hợp lệ khi đáp ứng đồng thời:

1.  Có aspect liên quan.
2.  Có evidence trực tiếp thể hiện vấn đề.
3.  Evidence phù hợp với định nghĩa của issue trong danh mục.
4.  Không có ngữ cảnh phủ định hoặc tích cực làm đảo nghĩa.
5.  Không có mâu thuẫn chưa được giải quyết giữa các mệnh đề.

Nếu thiếu một trong các điều kiện trên, không tự động gán issue. Có thể
đưa kết quả vào `NEEDS_REVIEW` nếu vấn đề có khả năng tồn tại nhưng chưa
đủ bằng chứng.

Ví dụ với `OP007 - Không gian không sạch`:

  ------------------------------------------------------------------------
  Feedback                             Có gán OP007? Lý do
  --------------------- ---------------------------- ---------------------
  "Không gian không                           Có thể Bằng chứng trực tiếp
  sạch."                                             về vệ sinh

  "Bàn còn nhiều vết                          Có thể Bằng chứng trực tiếp
  bẩn."                                              về vệ sinh

  "Giá hợp lý, sẽ giới                         Không Không đề cập vệ sinh
  thiệu bạn bè."                                     

  "Quán đẹp, giá hợp                           Không Không có bằng chứng
  lý."                                               về vệ sinh

  "Không gian thoáng                           Không Nhận xét tích cực,
  mát."                                              không phải vấn đề vệ
                                                     sinh

  "Quán đông khách."                           Không Không chứng minh
                                                     không gian bẩn
  ------------------------------------------------------------------------

`OP007` không được gán chỉ vì feedback có chứa một từ chung như `quán`,
`khách`, `không gian` hoặc vì KB tìm thấy một quy tắc gợi ý không liên
quan.

### 22.4. Quy tắc Severity

Severity không được suy ra trực tiếp từ sentiment hoặc confidence.

-   `LOW`: góp ý nhẹ, tác động hạn chế, chưa có dấu hiệu ảnh hưởng lớn.
-   `MEDIUM`: có ảnh hưởng đến trải nghiệm nhưng chưa thể hiện tính khẩn
    cấp.
-   `HIGH`: có bằng chứng về ảnh hưởng đáng kể đến trải nghiệm, đơn hàng
    hoặc hoạt động cửa hàng.
-   `CRITICAL`: có dấu hiệu rủi ro an toàn, sức khỏe hoặc sự cố nghiêm
    trọng; cần chuyển người có trách nhiệm xác minh.

Không gán `HIGH` hoặc `CRITICAL` chỉ vì model có confidence cao.
Confidence cao chỉ thể hiện mức độ chắc chắn của dự đoán theo model,
không chứng minh mức độ nghiêm trọng của sự cố.

Nếu không có operational issue, severity phải là `NONE` hoặc null theo
quy ước schema của hệ thống. Không gán severity cho một issue không tồn
tại.

### 22.5. Negative Evidence và Context Validation

Trước khi xác nhận issue, Validation Engine phải kiểm tra:

-   **Negation:** `không bẩn`, `không phải đợi lâu`, `không quá ngọt`.
-   **Positive context:** `phục vụ nhanh`, `bàn sạch`, `giá hợp lý`.
-   **Contrast:** `đợi hơi lâu nhưng nước ngon`.
-   **Uncertain wording:** `hình như`, `có vẻ`, `không rõ`.
-   **General context:** `quán đông`, `quán vắng`, `giờ cao điểm`.
-   **Sarcasm:** `nhanh thật, chỉ đợi 40 phút`.

Không được coi sự xuất hiện của một từ trong từ điển là bằng chứng đủ để
xác nhận issue. Từ điển chỉ tạo candidate; ngữ cảnh và evidence mới
quyết định kết quả.

### 22.6. Trạng thái kiểm duyệt kết quả

Đề xuất sử dụng các trạng thái:

  -----------------------------------------------------------------------
  Trạng thái              Ý nghĩa                 Cách xử lý
  ----------------------- ----------------------- -----------------------
  `AUTO_APPROVED`         Có evidence rõ, kết quả Được dùng trong báo cáo
                          nhất quán và đạt ngưỡng 
                          chất lượng              

  `NEEDS_REVIEW`          Evidence chưa rõ,       Chờ quản lý/người phụ
                          confidence thấp hoặc có trách xem xét
                          mâu thuẫn               

  `REJECTED`              Phân loại sai hoặc      Không tính vào
                          không có căn cứ         operational issue

  `MANUALLY_CONFIRMED`    Kết quả đã được người   Được dùng theo trạng
                          có thẩm quyền xác nhận  thái đã xác nhận
  -----------------------------------------------------------------------

Ngưỡng confidence phải được xác định bằng tập validation thực tế cho
từng tác vụ. Không dùng một ngưỡng duy nhất cho tất cả aspect, issue và
severity nếu chất lượng dự đoán giữa các nhãn khác nhau.

### 22.7. Schema đầu ra đề xuất

``` json
{
  "feedback_id": "FB001",
  "analysis": [
    {
      "evidence": "Cho hơi lâu",
      "aspect": "WAITING_TIME",
      "sentiment": "NEGATIVE",
      "confidence": 0.91
    },
    {
      "evidence": "chất lượng tốt",
      "aspect": "PRODUCT_QUALITY",
      "sentiment": "POSITIVE",
      "confidence": 0.96
    }
  ],
  "operational_issues": [],
  "review_status": "AUTO_APPROVED"
}
```

Các giá trị confidence trong ví dụ chỉ mang tính minh họa, không phải
kết quả benchmark hoặc kết quả inference thực tế.

Khi có issue:

``` json
{
  "issue_code": "OP007",
  "evidence": "Bàn còn nhiều vết bẩn",
  "related_aspect": "CLEANLINESS",
  "severity": "HIGH",
  "confidence": 0.89,
  "review_status": "NEEDS_REVIEW"
}
```

Ví dụ trên chỉ minh họa cấu trúc dữ liệu. Severity thực tế phải được xác
định theo chính sách vận hành và mức độ ảnh hưởng đã được xác minh.

Nếu không có issue:

``` json
{
  "operational_issues": [],
  "review_status": "AUTO_APPROVED"
}
```

Không dùng một mã issue mặc định để lấp chỗ trống.

### 22.8. Validation Rules dạng logic

``` text
FOR EACH predicted_aspect:
    REQUIRE evidence is not empty
    REQUIRE evidence exists in original_feedback
    REQUIRE evidence supports predicted_aspect

FOR EACH predicted_operational_issue:
    REQUIRE related_aspect exists
    REQUIRE evidence is not empty
    REQUIRE evidence supports issue_definition
    REQUIRE context_validation == PASS

    IF any requirement fails:
        reject issue or set NEEDS_REVIEW

FOR EACH severity:
    IF operational_issue does not exist:
        severity = NONE

    IF severity in [HIGH, CRITICAL]:
        REQUIRE explicit impact evidence
        REQUIRE applicable business rule

IF contradictory evidence exists:
    set review_status = NEEDS_REVIEW
```

Đây là logic nghiệp vụ tham khảo; cần triển khai thành validator có unit
test ở backend hoặc AI service.

### 22.9. Bộ kiểm thử chống phân loại sai (Regression Test Set)

Các câu sau phải được đưa vào bộ test cố định. Mỗi lần thay checkpoint,
tokenizer, preprocessing, taxonomy, KB hoặc business rules đều phải chạy
lại bộ test này.

  ---------------------------------------------------------------------------------------
                    STT Feedback         Aspect/Sentiment kỳ vọng        Operational
                                                                         Issue
  --------------------- ---------------- ------------------------------- ----------------
                      1 "Giá hợp lý, sẽ  `PRICE_VALUE / POSITIVE`, có    Không có
                        giới thiệu bạn   thể `OVERALL / POSITIVE`        
                        bè."                                             

                      2 "Không gian      `CLEANLINESS / NEGATIVE`        Có thể `OP007`,
                        không sạch, bàn                                  cần kiểm tra
                        còn bẩn."                                        severity

                      3 "Không gian sạch `CLEANLINESS / POSITIVE`,       Không có
                        sẽ, thoáng mát." `STORE_AMBIENCE / POSITIVE` nếu 
                                         đủ bằng chứng                   

                      4 "Phục vụ nhanh,  `WAITING_TIME / POSITIVE` hoặc  Không có
                        sẽ quay lại."    `SERVICE_QUALITY / POSITIVE`    
                                         theo taxonomy đã thống nhất     

                      5 "Không phải đợi  `WAITING_TIME / POSITIVE`       Không có
                        lâu."                                            

                      6 "Cho hơi lâu     `WAITING_TIME / NEGATIVE`;      Chưa đủ căn cứ
                        nhưng chất lượng `PRODUCT_QUALITY / POSITIVE`    tạo issue nghiêm
                        tốt."                                            trọng

                      7 "Quán đông nhưng `WAITING_TIME / POSITIVE` hoặc  Không có
                        phục vụ nhanh."  `SERVICE_QUALITY / POSITIVE`    

                      8 "Quán đông."     Không tự kết luận sentiment     Không có
                                         tiêu cực về thời gian chờ       

                      9 "Giá cao nhưng   `PRICE_VALUE` cần phân tích sắc Không tự tạo
                        chất lượng xứng  thái giá và giá trị trong ngữ   issue
                        đáng."           cảnh                            

                     10 "Đợi có 40 phút  `WAITING_TIME / NEGATIVE`, có   Có thể xem xét
                        thôi, nhanh      thể đánh dấu sarcasm            `OP005` sau
                        thật."                                           validation

                     11 "Bàn sạch, nhân  `CLEANLINESS / POSITIVE`;       Không có
                        viên thân        `STAFF_ATTITUDE / POSITIVE`     
                        thiện."                                          

                     12 "Nước ngon nhưng `PRODUCT_QUALITY / POSITIVE`;   Chỉ xem xét
                        nhân viên khó    `STAFF_ATTITUDE / NEGATIVE`     `OP006` nếu
                        chịu."                                           evidence đủ rõ
  ---------------------------------------------------------------------------------------

Lưu ý: Với những câu có nhiều cách gán aspect hợp lý, nhóm phát triển
phải thống nhất annotation guideline và lưu nhãn chuẩn trong dataset.
Không đánh giá model chỉ bằng việc so khớp một cách diễn giải chưa được
chuẩn hóa.

### 22.10. Quy tắc tạo báo cáo

-   Chỉ tính issue đã qua validation theo chính sách của hệ thống.
-   Tách số liệu `AUTO_APPROVED`, `MANUALLY_CONFIRMED` và `NEEDS_REVIEW`
    khi hiển thị nếu chúng có ý nghĩa khác nhau.
-   Không trình bày issue chưa xác minh như sự cố đã xảy ra.
-   Mỗi insight phải truy xuất được về feedback nguồn.
-   Đề xuất hành động phải gắn với issue/aspect và evidence cụ thể.
-   Không đề xuất tăng nhân sự, thay đổi ca làm hoặc thay đổi quy trình
    chỉ từ một feedback đơn lẻ nếu không có dữ liệu vận hành hỗ trợ.

Ví dụ báo cáo đúng:

> Có một phản hồi đề cập thời gian chờ hơi lâu, đồng thời khách hàng
> đánh giá chất lượng đồ uống tích cực. Đây là góp ý mức độ nhẹ; nên
> theo dõi thêm dữ liệu thời gian xử lý đơn trước khi kết luận về năng
> lực phục vụ giờ cao điểm.

Ví dụ báo cáo không hợp lệ:

> Chi nhánh thiếu nhân sự và cần bổ sung nhân viên ngay.

Kết luận thứ hai suy diễn nguyên nhân mà feedback không cung cấp.

### 22.11. Checklist nghiệm thu bổ sung

-   [ ] Mỗi aspect có evidence trích từ feedback gốc.
-   [ ] Mỗi operational issue có evidence phù hợp với định nghĩa issue.
-   [ ] Không gán issue từ từ khóa đơn lẻ.
-   [ ] Xử lý đúng phủ định và từ chỉ mức độ.
-   [ ] Tách sentiment theo từng aspect khi feedback có nhiều mệnh đề.
-   [ ] Không suy diễn nguyên nhân vận hành.
-   [ ] Không gán severity khi không có issue.
-   [ ] Kết quả mâu thuẫn hoặc không chắc chắn được chuyển
    `NEEDS_REVIEW`.
-   [ ] Báo cáo phân biệt issue dự đoán và issue đã được xác minh.
-   [ ] Regression test được chạy sau mỗi thay đổi model hoặc KB.
-   [ ] Quản lý có thể xác nhận, bác bỏ hoặc điều chỉnh kết quả và lưu
    audit log.

------------------------------------------------------------------------

## 23. Lưu ý triển khai

1.  PhoBERT là mô hình nền tảng; chất lượng phân loại phụ thuộc
    checkpoint, dữ liệu gán nhãn, cách huấn luyện và tác vụ cụ thể.
2.  Knowledge Base không tự làm PhoBERT hiểu đúng hơn nếu pipeline không
    sử dụng KB trong inference, post-processing hoặc training.
3.  Các quy tắc trong phần 22 cần được triển khai thành validation
    logic, không chỉ lưu dưới dạng văn bản để tham khảo.
4.  Nên xây dựng tập dữ liệu gồm ví dụ đúng, ví dụ dễ nhầm và ví dụ đối
    chứng để đánh giá false positive.
5.  Theo dõi riêng precision của từng operational issue. Với issue có
    tác động lớn, ưu tiên giảm false positive và yêu cầu xác minh của
    con người trước khi hiển thị như sự cố đã xác nhận.
6.  Không dùng confidence score như xác suất đúng đã được hiệu chuẩn nếu
    chưa thực hiện calibration trên tập dữ liệu phù hợp.
