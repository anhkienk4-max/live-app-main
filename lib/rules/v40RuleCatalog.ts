export type RuleGroupId = 'governance' | 'schedule' | 'staffing' | 'attendance' | 'live' | 'people' | 'data' | 'operations' | 'policy'
export type RuleCapabilityKind = 'engine' | 'managed' | 'reference'

export interface OpsRuleDefinition {
  id: string
  group: RuleGroupId
  title: string
  titleEn: string
  body: string
  bodyEn: string
  capability: RuleCapabilityKind
  linkedHref: string
}

export const OPS_RULE_GROUPS: readonly { id: RuleGroupId; vi: string; en: string }[] = [
  {
    "id": "governance",
    "vi": "Phạm vi & phiên bản",
    "en": "Scope & versions"
  },
  {
    "id": "schedule",
    "vi": "Lịch, nguồn & tài nguyên",
    "en": "Schedule, sources & resources"
  },
  {
    "id": "staffing",
    "vi": "Đăng ký & điều phối",
    "en": "Registration & staffing"
  },
  {
    "id": "attendance",
    "vi": "Chấm công & giờ thực tế",
    "en": "Attendance & actual time"
  },
  {
    "id": "live",
    "vi": "Live, sự cố & báo cáo",
    "en": "Live, incidents & reports"
  },
  {
    "id": "people",
    "vi": "Nhân sự & Payroll",
    "en": "People & payroll"
  },
  {
    "id": "data",
    "vi": "Kho file, OCR & danh mục",
    "en": "Files, OCR & catalog"
  },
  {
    "id": "operations",
    "vi": "Quản trị & bảo trì",
    "en": "Administration & maintenance"
  },
  {
    "id": "policy",
    "vi": "Nội quy & mở rộng",
    "en": "Workplace policies & expansion"
  }
] as const

export const OPS_RULE_CATALOG: readonly OpsRuleDefinition[] = [
  {
    "id": "QT-01",
    "group": "governance",
    "title": "Nhóm mặc định theo Brand, nền tảng, chiến dịch",
    "titleEn": "Configuration scope and inheritance",
    "body": "V35 tra ưu tiên theo chiến dịch có Brand + nền tảng, Brand + nền tảng, Brand, nền tảng, rồi mặc định toàn hệ thống. Cần hiện ngay nguồn quy tắc trên từng ca, và chỉ mở phạm vi được phê duyệt cho loại quy tắc đó.",
    "bodyEn": "Resolve campaign, brand and platform overrides against the global defaults. Show the source of the effective rule for each shift.",
    "capability": "engine",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-02",
    "group": "governance",
    "title": "Ngày hiệu lực giờ ICT và lịch sử",
    "titleEn": "Effective dates and history",
    "body": "V35 có xem trước, lịch phát hành/duyệt mẫu và lịch sử. Thiết kế thêm thời điểm bắt đầu/kết thúc thực sự áp dụng, phiên bản có hiệu lực với ca và kết quả áp dụng đọc lại được.",
    "bodyEn": "Show draft, approval and effective dates in ICT. Record the policy version used by each shift.",
    "capability": "engine",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-03",
    "group": "governance",
    "title": "Cấu hình riêng, kế thừa và xung đột",
    "titleEn": "Overrides and conflicts",
    "body": "Hiện giá trị gốc, giá trị ghi đè, nguyên nhân khi nhiều lớp cùng khớp và thao tác quay về kế thừa. Giữ lý do và người thay đổi.",
    "bodyEn": "Show inherited and overridden values and explain which matching scope wins. Record who changed a value and why.",
    "capability": "engine",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-04",
    "group": "governance",
    "title": "Mô phỏng trước khi áp dụng",
    "titleEn": "Preview before applying",
    "body": "V35 đếm ca dùng quy tắc và thay đổi mức sẵn sàng. Roadmap cần danh sách ca hoặc đối tượng tương lai bị ảnh hưởng, ca sẽ vướng lỗi, so sánh trước/sau và phiên bản được mô phỏng.",
    "bodyEn": "Preview affected future shifts, new exceptions, conflicts and the proposed version before applying a rule.",
    "capability": "engine",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-05",
    "group": "governance",
    "title": "Quyền sửa, quyền duyệt và khóa sau duyệt",
    "titleEn": "Edit and approve permissions",
    "body": "Dùng quyền hệ thống riêng với vai trò trong ca. Quyền xem/sửa/duyệt theo phạm vi, có kiểm tra ở nguồn xử lý. Hạn chế quyền sửa lịch, duyệt Payroll và thao tác nhạy cảm theo quyết định hiện hành.",
    "bodyEn": "Separate system permission from the staffing role. Apply scope checks to viewing, editing, approving and protected changes.",
    "capability": "engine",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-06",
    "group": "governance",
    "title": "Allow/deny theo tài khoản, hạn dùng và hoàn tác",
    "titleEn": "Account allowances, denials and expiry",
    "body": "V35 có mẫu override audit.view_team cho Leader. Kiểm kê từng quyền đang được phép ghi đè trước khi mở thêm. Hiện lý do, hiệu lực, cấp quyền/thu hồi và quyền thực tế.",
    "bodyEn": "Show who granted or revoked an exception, its effective period and the resulting permissions.",
    "capability": "managed",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-07",
    "group": "governance",
    "title": "Lịch sử và khôi phục",
    "titleEn": "History and restore",
    "body": "So sánh giá trị, ai sửa, thời điểm, lý do, quyền và phạm vi. Khôi phục tạo bản mới có hiệu lực do người có quyền chọn. Báo cáo, ca và kỳ lương đã khóa cần giữ căn cứ cũ.",
    "bodyEn": "Compare values, actor, timestamp and reason. Restore as a new version while retaining the basis of locked records.",
    "capability": "engine",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-08",
    "group": "governance",
    "title": "Vai trò, nhận dạng và lọc",
    "titleEn": "Roles, identity and filters",
    "body": "Vai trò ưa thích tách vai trò công việc. Ghi nhận chính thức ưu tiên hơn nhãn nhập; nhãn nhập ưu tiên hơn chưa phân công. Lọc nhiều giá trị cùng nhóm dùng OR; giữa nhóm dùng AND theo hợp đồng của màn.",
    "bodyEn": "Keep preferred roles separate from staffing roles. Confirmed assignments take precedence over import labels. Use OR within a filter group and AND between groups.",
    "capability": "reference",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-09",
    "group": "governance",
    "title": "Lưu và phiên bản dữ liệu",
    "titleEn": "Persistence and record versions",
    "body": "Kết quả lưu thành công ở app thật cần dữ liệu có thẩm quyền đọc lại. Kiểm tra phiên bản khi áp dụng; thử lại cùng thao tác phải tránh tác động trùng. Hiện chờ, xung đột, lỗi, chỉ xem hoặc đã áp dụng.",
    "bodyEn": "A successful save requires authoritative readback. Check versions, make retries safe and distinguish pending, conflict, failed and applied states.",
    "capability": "managed",
    "linkedHref": "/settings?tab=system"
  },
  {
    "id": "QT-10",
    "group": "schedule",
    "title": "Ngày nghiệp vụ, múi giờ, ca qua đêm",
    "titleEn": "Business date, timezone and overnight shifts",
    "body": "So khớp ngày lọc, ô lịch, khung qua 0h, báo cáo, chấm công và xuất theo ICT. Ghi rõ mốc cuối, ca qua tháng và cách xét hai khung tiếp giáp.",
    "bodyEn": "Use consistent ICT dates across calendar, attendance, reports and export. Handle overnight shifts, month boundaries and adjacent intervals.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-11",
    "group": "schedule",
    "title": "Trường bắt buộc và trạng thái hồ sơ tham chiếu",
    "titleEn": "Required fields and reference status",
    "body": "Brand, nền tảng, chiến dịch, studio, kênh, nguồn thực hiện và Agency theo nghiệp vụ. Availability và scope phải khớp trạng thái hồ sơ. Cần hiện nguyên nhân khi hồ sơ bị lưu trữ hoặc không thể chọn.",
    "bodyEn": "Validate brand, platform, campaign, studio, channel, execution source and agency. Explain when a reference is archived or unavailable.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-12",
    "group": "schedule",
    "title": "Nguồn lịch Google Sheets và phân quyền nguồn",
    "titleEn": "Sheets sources and source permissions",
    "body": "V35 kiểm tra URL và nạp dòng mẫu. Roadmap yêu cầu nguồn theo Brand/Agency/tab, cột khóa ca/phân đoạn, snapshot, cột mapping, so sánh trước/sau, xung đột chỉnh sửa, retry và rollback. Hướng ghi ngược Sheet có điều kiện duyệt riêng.",
    "bodyEn": "Map a source to its brand, agency, tab and shift keys. Preview changes and conflicts. A reverse write requires distinct approval.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-13",
    "group": "schedule",
    "title": "Nhập Excel/CSV, chất lượng và chống trùng",
    "titleEn": "Excel and CSV import quality",
    "body": "Chuẩn ngày, giờ, nền tảng, Brand, định biên, ca qua đêm, cấu trúc, nguồn và số người. Phân biệt hợp lệ/cảnh báo/lỗi, kiểm tra trùng trong tệp và dữ liệu cũ, hiển thị dòng gây lỗi và chỉ thử lại phần hỏng.",
    "bodyEn": "Validate dates, times, capacity and scope, flag duplicates and separate warnings from errors. Retry failed rows only.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-14",
    "group": "schedule",
    "title": "Phiên bản lịch và xuất",
    "titleEn": "Schedule versions and export",
    "body": "Theo dõi lệch giữa lịch dự kiến và đang dùng, nguồn nhập, kỳ và phạm vi lọc. Xuất một ca/chọn ca/theo lọc và theo cột được cấp quyền, gồm metadata theo chính sách.",
    "bodyEn": "Compare planned and current schedules. Export a permitted selection or filtered range with its source and version.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-15",
    "group": "schedule",
    "title": "Mẫu ca, ca lặp, sao chép và thao tác theo lô",
    "titleEn": "Templates, recurring shifts and bulk actions",
    "body": "V35 có chọn mẫu và tạo lặp. Cần quản lý mẫu, nháp, xem trước trùng, phạm vi khóa, lý do và kết quả từng ca sau thay đổi theo lô.",
    "bodyEn": "Preview generated shifts, overlaps, locks and the outcome of each bulk operation.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-16",
    "group": "schedule",
    "title": "Studio, phòng, thiết bị, shop và kênh",
    "titleEn": "Studio, equipment, shop and channel booking",
    "body": "Tách tài nguyên vật lý với tài khoản phát. Lịch đặt theo khung, trùng tài nguyên, tình trạng bảo trì, phương án dự phòng và quyền xử lý ngoại lệ theo roadmap.",
    "bodyEn": "Track physical resources separately from platform accounts. Check overlapping reservations, maintenance and backup resources.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-17",
    "group": "schedule",
    "title": "Lịch nghiệp vụ",
    "titleEn": "Business calendar",
    "body": "Ngày lễ, chiến dịch, Double Day/Payday, hạn báo cáo, khóa kỳ và bảo trì, với nguồn kiểm chứng và phạm vi. Dùng các thực thể đang có để tạo lớp lịch dùng chung.",
    "bodyEn": "Track sourced holidays, campaign days, report deadlines, period close and maintenance by scope.",
    "capability": "managed",
    "linkedHref": "/resources"
  },
  {
    "id": "QT-18",
    "group": "staffing",
    "title": "Đăng ký mở/đóng và hạn đăng ký",
    "titleEn": "Registration opening and cutoff",
    "body": "Hạn trước ca, phải duyệt hay tự xác nhận, tự đóng khi đủ người, điều kiện trạng thái ca và khả năng rút đăng ký. Hạn áp dụng ra sao theo khung hoặc chính sách thực tế cần hiển thị ngay.",
    "bodyEn": "Show the registration window, approval requirement, auto-close on capacity and withdrawal conditions.",
    "capability": "managed",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-19",
    "group": "staffing",
    "title": "Định biên và vai trò từng khung",
    "titleEn": "Segment staffing and roles",
    "body": "Số Host/Trợ/Kỹ thuật, nhiều người cùng vai trò, slot chung hay riêng, hạn chế giữ nhiều vai trò, kỹ năng và khóa từng vị trí. Không dùng số mặc định mẫu để xác nhận chính sách thật.",
    "bodyEn": "Set host, support and technical capacity. Account for shared positions, multi-role rules, skills and position locks.",
    "capability": "engine",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-20",
    "group": "staffing",
    "title": "Đủ điều kiện, phạm vi và chặn xung đột",
    "titleEn": "Eligibility, scope and conflicts",
    "body": "Tài khoản hoạt động, đúng vai trò/năng lực/Brand/Agency, còn suất, lịch trống, khóa điều phối, giờ nghỉ và giờ làm tối đa theo chính sách.",
    "bodyEn": "Check account status, capability, brand and agency scope, remaining capacity, overlapping shifts, rest and maximum hours.",
    "capability": "engine",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-21",
    "group": "staffing",
    "title": "Duyệt và phân công theo lô",
    "titleEn": "Bulk approval and assignment",
    "body": "Nêu rõ người, khung, vai trò, ca bị ảnh hưởng; xử lý tranh chỗ, đổi phiên bản, kết quả từng mục, phê duyệt có lý do và nhận lại kết quả từ nguồn xử lý.",
    "bodyEn": "Preview people, intervals and capacity. Handle stale revisions, concurrent applications and per-item results.",
    "capability": "managed",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-22",
    "group": "staffing",
    "title": "PASS thường/PASS chiến dịch",
    "titleEn": "Daily and campaign PASS lead time",
    "body": "App gốc có lead time Daily 120 phút và Campaign 1.440 phút, xét chiến dịch và điều kiện thay thế. Đây là quy tắc trong mã app gốc, không phải quyền tự sửa chính sách khi dựng giao diện.",
    "bodyEn": "The app source uses a 120-minute daily PASS lead and 1,440-minute campaign PASS lead. Show the applicable rule on the request.",
    "capability": "engine",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-23",
    "group": "staffing",
    "title": "Hết hạn PASS/Exchange và người duyệt",
    "titleEn": "PASS and exchange expiry",
    "body": "PASS chưa duyệt hết hạn lúc khung nguồn bắt đầu. Exchange dùng thời điểm bắt đầu sớm hơn giữa hai khung. Hết hạn giữ nguyên phân công. Giữ điều kiện người gửi, người nhận, người duyệt và quyền ngoại lệ.",
    "bodyEn": "Unapproved PASS expires at source segment start. Exchanges expire at the earlier of the two starts. Expiry preserves the roster.",
    "capability": "engine",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-24",
    "group": "staffing",
    "title": "Bàn giao, dự phòng, thay khẩn cấp",
    "titleEn": "Handover and emergency replacement",
    "body": "Chọn chính xác ca/khung/người, nguồn và đối ứng, giờ hiệu lực, năng lực người thay, thiếu vị trí còn lại, lý do và lịch sử. Trường hợp chuyển Trợ sang Host theo từng đoạn thuộc roadmap Workforce.",
    "bodyEn": "Record exact segment, person, skills, effective time, remaining coverage, reason and approved temporary role changes.",
    "capability": "managed",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-25",
    "group": "staffing",
    "title": "Thay đổi sau khi ca đã chạy hoặc đã khóa",
    "titleEn": "Changes after start or lock",
    "body": "Giữ lịch gốc, ảnh gốc và các phân đoạn đã xác minh. Thay đổi cần phân biệt sự kiện ghi nhận, phạm vi giờ hiệu lực và lần duyệt; ca hoặc kỳ khóa đi qua hiệu chỉnh có kiểm toán.",
    "bodyEn": "Preserve the original assignment, evidence and approved intervals. Route protected changes through a versioned correction.",
    "capability": "managed",
    "linkedHref": "/staffing"
  },
  {
    "id": "QT-26",
    "group": "attendance",
    "title": "Cửa sổ Check-in và Check-out",
    "titleEn": "Check-in and check-out windows",
    "body": "Màn app gốc tính cửa sổ chuẩn Check-in từ đầu khung −120 phút đến cuối khung, Check-out từ đầu khung đến cuối khung +120 phút. Helper kết quả có nhãn cảnh báo ngoài cửa sổ để đối soát. V35 dùng cửa sổ mẫu mặc định Check-in −15/+30 phút, Check-out −15/+30 phút trong điều kiện cho phép bấm. Tách cấu hình cảnh báo khỏi điều kiện chặn, xử lý ca qua đêm và kiểm chứng thêm hành vi nhận ảnh phía máy chủ trước khi chốt.",
    "bodyEn": "Show opening and closing separately for each event and distinguish a warning from a blocking limit. Compare the app baseline and the local prototype.",
    "capability": "engine",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-27",
    "group": "attendance",
    "title": "Mốc có mặt theo vai trò",
    "titleEn": "Role-specific presence deadlines",
    "body": "Theo yêu cầu RC19, Host T−15, Trợ T−30 tính theo khung yêu cầu của người đó. Kỹ thuật/chiến dịch dùng quy tắc đã xác minh. Cửa sổ gửi ảnh, mốc có mặt và giờ tính công là ba thông tin riêng.",
    "bodyEn": "Host T−15 and support T−30 under the verified rule. Show the source and keep presence, submission windows and approved payable work separate.",
    "capability": "engine",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-28",
    "group": "attendance",
    "title": "Hạn trễ, về sớm, vắng và miễn trừ",
    "titleEn": "Late arrival, early departure, absence and exemptions",
    "body": "Hiện thời gian ghi nhận được, phút đến trễ thực tế, ngưỡng của từng loại báo cáo, ngoại lệ có duyệt và sự kiện đủ căn cứ. Có trạng thái thiếu chứng cứ/chưa xác định. Mốc có mặt và ngưỡng hiệu suất dùng mục đích riêng.",
    "bodyEn": "Show facts, thresholds, decisions and verified evidence. Keep uncertain and excused cases distinct.",
    "capability": "managed",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-29",
    "group": "attendance",
    "title": "Ảnh vào/ra và nguồn nhập",
    "titleEn": "Attendance images and capture source",
    "body": "Phân biệt check_in với check_out, chụp và chọn ảnh, trạng thái tải, retry, nhãn nguồn và ảnh gốc. App thật cần thời điểm máy chủ chấp nhận, đúng khung, định danh người và bộ minh chứng.",
    "bodyEn": "Keep entry and exit photos separate. Track camera or upload, accepted time, evidence, retry and attachment scope.",
    "capability": "managed",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-30",
    "group": "attendance",
    "title": "Chấm công hộ, sai/mất ảnh, hiệu chỉnh",
    "titleEn": "Proxy attendance and evidence correction",
    "body": "Chọn người đã phân công, phân đoạn, loại sự kiện, thời điểm ghi nhận và thời điểm hiệu lực; lý do, minh chứng, người duyệt và nhật ký. App gốc có giao diện proxy và luồng hiệu chỉnh riêng; nút proxy trong component được khóa chờ RPC.",
    "bodyEn": "Select the approved worker, exact segment and event. Preserve original and corrected time, evidence, reason and audit.",
    "capability": "managed",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-31",
    "group": "attendance",
    "title": "Duyệt ảnh và duyệt giờ làm",
    "titleEn": "Photo review and actual work approval",
    "body": "Duyệt/từ chối/yêu cầu thay minh chứng, kiểm tra quyền và nguồn file. Quyết định giờ làm thực tế là bước riêng, kể cả khi ảnh được chấp nhận.",
    "bodyEn": "Review photo acceptance separately from approval of actual worked time.",
    "capability": "managed",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-32",
    "group": "attendance",
    "title": "Ghép công lịch sử",
    "titleEn": "Historical attendance matching",
    "body": "Ánh xạ tên/email/alias, Brand/nền tảng/ca/khung/vai trò, xử lý nhiều ứng viên khớp, không ghi khi chưa xác nhận. Có kiểm tra trùng, kết quả từng dòng, nháp và xuất chênh lệch.",
    "bodyEn": "Match aliases, shift, role and interval. Review ambiguous or duplicate rows and preserve source evidence.",
    "capability": "managed",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-33",
    "group": "attendance",
    "title": "Giới hạn và chính sách mở rộng",
    "titleEn": "Hours limits and optional policies",
    "body": "Giờ tối đa, thời gian nghỉ giữa ca, qua đêm, giới hạn hoặc ngoại lệ theo loại hợp đồng. Vị trí/PIN là lựa chọn conditional trong roadmap, cần căn cứ và phê duyệt trước khi áp dụng.",
    "bodyEn": "Manage limits, rest and applicable exceptions. Location or PIN constraints remain subject to approved policy.",
    "capability": "engine",
    "linkedHref": "/calendar?tab=attendance"
  },
  {
    "id": "QT-34",
    "group": "live",
    "title": "Kiểm tra sẵn sàng trước Live",
    "titleEn": "Pre-live readiness",
    "body": "Điều kiện theo ca: studio, tài khoản, link phù hợp nền tảng, check-in, thiết bị, sản phẩm và kịch bản khi cần. Hiện mục thiếu và ai phụ trách trước khi thao tác.",
    "bodyEn": "Show required studio, account, URL, attendance, equipment, product and script with the outstanding owner or action.",
    "capability": "engine",
    "linkedHref": "/live"
  },
  {
    "id": "QT-35",
    "group": "live",
    "title": "Vòng đời phiên và nguồn hình",
    "titleEn": "Session lifecycle and video source",
    "body": "Tách giờ kế hoạch với bắt đầu/kết thúc thực, tạm dừng/gián đoạn, lỗi nguồn, khóa link, tuổi dữ liệu và retry. Trạng thái phiên cần có nguồn; phiên đang theo dõi cần phân biệt link gốc, xem cục bộ và phát từ xa.",
    "bodyEn": "Distinguish planning, actual live, pause and end. Show source access, stale data, local or permitted remote viewing and retry.",
    "capability": "managed",
    "linkedHref": "/live"
  },
  {
    "id": "QT-36",
    "group": "live",
    "title": "Cảnh báo và chuyển cấp",
    "titleEn": "Operational alerts and escalation",
    "body": "Sắp vào ca, thiếu người, check-in, trễ bắt đầu, gián đoạn, vượt giờ, chưa xác nhận, link, report, đăng ký, bàn giao, điều chỉnh công và vắng. Ngưỡng phút, mức độ, người nhận, hạn xử lý và quy tắc gộp cảnh báo.",
    "bodyEn": "Configure event, time threshold, severity, audience, lead time, deadline and grouping.",
    "capability": "engine",
    "linkedHref": "/live"
  },
  {
    "id": "QT-37",
    "group": "live",
    "title": "KPI và ảnh dashboard",
    "titleEn": "KPIs and dashboard images",
    "body": "Nhịp cập nhật theo phạm vi, nguồn API/Excel/OCR/thủ công, giờ đo, độ tươi, số 0 so với lúc chưa có dữ liệu, lịch sử sửa và quyền xem. Hiện KPI đang dùng phiên bản nào.",
    "bodyEn": "Show cadence, source, last verified time, units, zero versus missing data and revision history.",
    "capability": "managed",
    "linkedHref": "/live"
  },
  {
    "id": "QT-38",
    "group": "live",
    "title": "Sự cố, ghi chú và ngoại lệ",
    "titleEn": "Incidents, notes and operational exceptions",
    "body": "Giai đoạn trước/trong/sau, loại sự cố, khung và người liên quan, bản nháp, gửi duyệt, yêu cầu sửa, lý do, bằng chứng và ảnh hưởng. Ghi chú thông thường và quyết định tác động công/lương có luồng khác nhau.",
    "bodyEn": "Capture timing, affected segment, draft, evidence, decision and reason. Record financial or staffing effects separately.",
    "capability": "managed",
    "linkedHref": "/live"
  },
  {
    "id": "QT-39",
    "group": "live",
    "title": "Nghĩa vụ và hạn báo cáo",
    "titleEn": "Report obligations and deadlines",
    "body": "Tạo nhiệm vụ đúng ca/người sau kết thúc; hạn nộp, nhắc, quá hạn/chuyển cấp, chỉ số bắt buộc, kiểm tra minh chứng trước nộp.",
    "bodyEn": "Create the obligation for the authorized owner, with due date, reminders, missing metrics and required evidence.",
    "capability": "engine",
    "linkedHref": "/live"
  },
  {
    "id": "QT-40",
    "group": "live",
    "title": "Duyệt báo cáo và khóa phiên bản",
    "titleEn": "Report review and version lock",
    "body": "Nháp → nộp → duyệt/yêu cầu sửa → xác nhận, mở lại hoặc lưu trữ theo quyền; giữ người duyệt, phiên bản và căn cứ xuất. Chốt kỳ có trạng thái rõ.",
    "bodyEn": "Keep draft, submission, review, correction, confirmation, reopening and archive with revision and export basis.",
    "capability": "engine",
    "linkedHref": "/live"
  },
  {
    "id": "QT-41",
    "group": "live",
    "title": "Nhóm minh chứng và đầu ra",
    "titleEn": "Evidence categories and reporting exports",
    "body": "Phân loại ảnh trước/sau, dashboard tổng hợp/định kỳ, ảnh live, ảnh khác đúng quy tắc hiện hành. Điểm lưu, quyền và lưu giữ theo loại. Đầu ra Excel/PDF/CSV dùng dữ liệu đã duyệt, thời điểm và bộ lọc thích hợp.",
    "bodyEn": "Apply categories, permission, retention, and fallback. Include the approved revision, date and filtered scope on export.",
    "capability": "managed",
    "linkedHref": "/live"
  },
  {
    "id": "QT-42",
    "group": "people",
    "title": "Vòng đời tài khoản và danh tính",
    "titleEn": "Account lifecycle and identity",
    "body": "Xin cấp, xét duyệt, cấp tài khoản, kích hoạt, tạm ngưng, lưu trữ, xác minh email/nhân sự và alias. Vai trò hệ thống khác năng lực và vai trò phân công.",
    "bodyEn": "Track access requests, approvals, account creation, activation, archiving and identity or alias verification.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-43",
    "group": "people",
    "title": "Giờ thực tế, giờ đủ điều kiện tính công và OT",
    "titleEn": "Actual time, payable time and overtime",
    "body": "Phân biệt giờ kế hoạch, giờ xác minh, giờ duyệt và giờ tính lương. Tính theo giây khi có dữ liệu tương ứng, tránh chồng thời gian và không suy công từ ảnh check-in/out.",
    "bodyEn": "Keep scheduled, verified and approved intervals separate. Use approved seconds where available and avoid overlap.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-44",
    "group": "people",
    "title": "Kỳ, đơn giá và căn cứ đã áp dụng",
    "titleEn": "Payroll periods, rates and applied basis",
    "body": "Ngày hiệu lực, vai trò/phạm vi của đơn giá, giờ thường/OT, ngày/khung áp dụng và snapshot kỳ lương. Luật và mức tính cần phê duyệt thích hợp trước kích hoạt.",
    "bodyEn": "Use applicable scope, effective dates, approved rates and the period snapshot for regular time and overtime.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-45",
    "group": "people",
    "title": "Điều chỉnh, hỗ trợ hủy ca và ngoại lệ",
    "titleEn": "Adjustments, cancellation support and exceptions",
    "body": "Trạng thái đề nghị/xét/duyệt/từ chối, căn cứ, có hoặc không được tính, tách khoản hỗ trợ với giờ làm và hiển thị hiệu lực điều chỉnh. Nội quy, nhắc nhở và xác minh sự cố có luồng đánh giá riêng.",
    "bodyEn": "Keep a proposal, reason, evidence, review and authorized result. Track cancellation support separately from worked time.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-46",
    "group": "people",
    "title": "Đối soát công và khóa kỳ",
    "titleEn": "Reconciliation and period close",
    "body": "Xử lý bằng chứng thiếu, lương nháp/đang rà/khóa, kiểm tra chênh lệch trước tính lại, duyệt độc lập và xuất dữ liệu theo quyền. Sửa sau khóa cần yêu cầu và biên bản hiệu chỉnh có lịch sử.",
    "bodyEn": "Resolve missing proof, review draft differences and preserve locked payroll. Corrections use a reviewed workflow.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-47",
    "group": "people",
    "title": "Phiếu lương và tranh chấp",
    "titleEn": "Payslip and disputes",
    "body": "Member đọc phiếu của mình, xem căn cứ và gửi thắc mắc theo dòng/kỳ; phía Admin có hàng đợi, phản hồi, yêu cầu minh chứng và đề xuất hiệu chỉnh. V35 có yêu cầu và phản hồi mẫu trên thiết bị.",
    "bodyEn": "Members see their own statement and submitted questions. Admin reviews evidence, records a reply and uses an approved correction workflow.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-48",
    "group": "people",
    "title": "Hiệu suất, sự cố và xếp hạng",
    "titleEn": "Performance, incidents and ranking",
    "body": "Chỉ tiêu theo vai trò, nhóm/tháng, dữ liệu đủ mẫu, việc hoàn tất, thời lượng, đúng giờ, ngoại lệ và sự cố đủ căn cứ. Phân rõ bản minh họa, dữ liệu xác minh và danh mục giờ live/ngoài live.",
    "bodyEn": "Show role, period, minimum evidence, source, work completed and verified performance. Separate live from non-live time.",
    "capability": "managed",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-49",
    "group": "people",
    "title": "Hợp đồng, bảo hiểm và sự đồng ý",
    "titleEn": "Contracts, insurance and consent",
    "body": "Phân loại Employee/Freelancer/Agency theo xác minh; hiệu lực hợp đồng, bảo hiểm khi áp dụng, thông báo xử lý dữ liệu và căn cứ pháp lý. Lưu phiên bản nội quy, thời điểm hiệu lực và xác nhận đã đọc khi cần.",
    "bodyEn": "Track contract classification, effective periods, applicable insurance, notice, consent basis and policy acknowledgment.",
    "capability": "reference",
    "linkedHref": "/payroll"
  },
  {
    "id": "QT-50",
    "group": "data",
    "title": "Định tuyến và xác minh thư mục",
    "titleEn": "Storage routing and folder verification",
    "body": "Brand, platform và Nội bộ/Agency, ngày nghiệp vụ, provider gốc, kiểu cây thư mục, tên tệp, loại tài liệu và kiểm tra tuyến thư mục trước khi gắn. Legacy và canonical có hành vi được xác nhận theo từng nguồn.",
    "bodyEn": "Resolve brand, platform, internal or agency routing, business date, provider, folder profile, originals and verified paths.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-51",
    "group": "data",
    "title": "Quyền lưu, xem, tải, chia sẻ và liên kết",
    "titleEn": "File access, downloads, sharing and links",
    "body": "File riêng theo nguồn/Brand/ca, scope người xem, liên kết tới đối tượng có quyền, vòng đời link và xem đúng phiên bản. Tách quyền trong app với trạng thái quyền của provider.",
    "bodyEn": "Apply role and brand scope to originals and linked records. Verify provider access and file version separately.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-52",
    "group": "data",
    "title": "Toàn vẹn, lưu giữ, xóa và khôi phục file",
    "titleEn": "File integrity, retention, deletion and recovery",
    "body": "Phiên bản, trùng, checksum, đọc lại sau lưu, lỗi hoặc mồ côi, lưu trữ, giữ do tranh chấp, xóa/xuất dữ liệu cá nhân, người chịu trách nhiệm. Hạn lưu là chính sách theo loại dữ liệu.",
    "bodyEn": "Track checksums, readback, versions, orphaned files, holds, retention rules, export and authorized deletion.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-53",
    "group": "data",
    "title": "OCR",
    "titleEn": "OCR provider and review policy",
    "body": "Bật/tắt, Local/Vision/so sánh, provider và Model ID, ngưỡng thời gian, số lần thử lại, hạn mức, TikTok/Shopee, lưu chẩn đoán, độ tin cậy/nguồn từng trường và đối chiếu trước khi áp dụng.",
    "bodyEn": "Control local or vision mode, timeout, retry, quota and platform scope. Preserve source, confidence and human correction before applying.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-54",
    "group": "data",
    "title": "Sổ dữ liệu nguồn và đối soát marketplace",
    "titleEn": "Marketplace source registry and reconciliation",
    "body": "Provider/shop/Brand/platform/thời gian/ca; mapping cột, đơn vị và tiền tệ; dấu trùng, gốc → chuẩn hóa → ghép phiên → xác minh. Giữ phiên bản số liệu khi khóa kỳ và bằng chứng nguồn.",
    "bodyEn": "Track provider, shop, source, units, duplicates, match confidence and the verified session snapshot.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-55",
    "group": "data",
    "title": "Brand, Shop, nền tảng, sản phẩm và SKU",
    "titleEn": "Brand, shop, platform, products and SKUs",
    "body": "Trạng thái hoạt động/bản nháp/lưu trữ, mã và mapping theo sàn, biến thể, account/shop theo Brand, hồ sơ tài nguyên và quyền chỉnh sửa.",
    "bodyEn": "Validate identifiers, variants, mappings, permissions, active states and archive history.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-56",
    "group": "data",
    "title": "Chiến dịch, voucher và cơ chế",
    "titleEn": "Campaigns, vouchers and promotional rules",
    "body": "Hiệu lực từ–đến, nền tảng/Brand thuộc phạm vi, điều kiện áp dụng SKU, ưu đãi, xung đột thời gian, nguồn tài liệu và nhật ký thay đổi.",
    "bodyEn": "Check effective dates, eligible brands, channels and SKUs, conflicting rules and the attached policy history.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-57",
    "group": "data",
    "title": "Claims và tài sản",
    "titleEn": "Claims and assets",
    "body": "Quyền tài liệu, duyệt claim, ngày hiệu lực và phiên bản hiện hành, file tham chiếu, quyền truy cập Brand, trạng thái chờ/đã công bố/hết hạn.",
    "bodyEn": "Track brand access, evidence, approved wording, publication, version dates and provider access.",
    "capability": "managed",
    "linkedHref": "/storage"
  },
  {
    "id": "QT-58",
    "group": "operations",
    "title": "Thông báo",
    "titleEn": "Notifications",
    "body": "Loại sự kiện, nhóm, mức ưu tiên, người nhận theo quyền, nhắc lại/chuyển cấp, hạn dùng, đã gửi/đã đọc, chống trùng và liên kết đến bản ghi.",
    "bodyEn": "Set recipient scope, event, priority, expiration, read state, grouping, reminders and related-record links.",
    "capability": "engine",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-59",
    "group": "operations",
    "title": "Tự động hóa nghiệp vụ",
    "titleEn": "Workflow automation",
    "body": "Trigger được phép như thiếu người, báo cáo quá hạn, nhập lỗi hoặc cần nhắc. Mỗi rule cần điều kiện, phạm vi, chủ sở hữu, lịch, hành động, chạy thử, bật/tắt và nhật ký.",
    "bodyEn": "Show approved trigger, scope, condition, owner, schedule, action, dry run and audit.",
    "capability": "managed",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-60",
    "group": "operations",
    "title": "Tác vụ và ngoại lệ",
    "titleEn": "Jobs and exceptions",
    "body": "Hàng đợi, đang chạy, thành công/một phần/lỗi, thời điểm đọc lại, số dòng, phần được thử lại, phiên bản và quyền xử lý. Liên kết dữ liệu gốc và audit theo mã tương quan.",
    "bodyEn": "Show status, items affected, source, time, version, failed scope and safe retry.",
    "capability": "managed",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-61",
    "group": "operations",
    "title": "Bảo trì hệ thống",
    "titleEn": "System maintenance",
    "body": "Lịch bắt đầu/kết thúc ICT, chức năng/đối tượng bị ảnh hưởng, thông báo trước, chế độ chỉ đọc hoặc chặn ghi có chọn lọc, hủy/kết thúc và nhật ký. Luồng đang chạy như Live, Chấm công, Báo cáo và Payroll cần được tính trong tác động.",
    "bodyEn": "Set ICT start and end, impacted modules and roles, lead notice, status and cancellation. Protect in-flight work.",
    "capability": "managed",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-62",
    "group": "operations",
    "title": "Tích hợp, trạng thái dịch vụ và feature flag",
    "titleEn": "Integrations, service status and feature flags",
    "body": "Kết nối theo provider, quyền, quota, hết phiên, lần xác minh gần nhất, lỗi và trạng thái không rõ. Các cờ tính năng theo phiên bản/phạm vi, có lý do và lịch sử.",
    "bodyEn": "Show provider verification, expiry, permissions, quotas, errors and effective feature scope.",
    "capability": "managed",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-63",
    "group": "operations",
    "title": "Kiểm toán",
    "titleEn": "Audit policy",
    "body": "Quyền đọc và xuất, lọc theo nghiệp vụ/thời gian, che dữ liệu giống nhau giữa chi tiết/JSON/Excel, truy vết actor/đối tượng/mã tương quan, lưu trữ, rà soát và khôi phục có phiên bản.",
    "bodyEn": "Control read and export scope, consistent masking, traceability, reviews, retention and version-checked recovery.",
    "capability": "managed",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-64",
    "group": "operations",
    "title": "Sao lưu, khôi phục và hoạt động hệ thống",
    "titleEn": "Backup, recovery and service operations",
    "body": "Tình trạng sao lưu, lần xác minh, phạm vi/nguồn tệp, bằng chứng khôi phục, lịch sử và quyền thao tác. V35 đã có sao lưu JSON/ZIP cục bộ. Theo dõi sức khỏe thật và khôi phục server thuộc quản trị.",
    "bodyEn": "Track last backup verification, recovery evidence, ownership, scope and runtime health.",
    "capability": "managed",
    "linkedHref": "/maintenance"
  },
  {
    "id": "QT-65",
    "group": "policy",
    "title": "Phòng, tài sản, tác phong và bảo mật",
    "titleEn": "Room assets, conduct and confidentiality",
    "body": "Nội quy gốc có quyền vào phòng, thay layout, sửa thiết bị, sử dụng điện thoại, dọn phòng, trả sample/props, bảo mật thông tin và sự cố tài sản. Tra được theo phiên bản và xem checklist tại ca.",
    "bodyEn": "Track room access, setup permissions, equipment care, privacy, role-specific checklists and reviewed incidents.",
    "capability": "reference",
    "linkedHref": "/payroll?tab=rules"
  },
  {
    "id": "QT-66",
    "group": "policy",
    "title": "Nghiệm thu riêng theo Host, Trợ và Kỹ thuật",
    "titleEn": "Acceptance by production role",
    "body": "Nội quy có giờ có mặt theo vai trò, check-in trên group, ảnh outfit, thời hạn recap, chuẩn bị giỏ hàng/voucher, dashboard/visibility, ảnh Drive và nghiệm thu. Ví dụ mốc check-out trên group 15 phút sau live là nghĩa vụ nội quy riêng với cửa sổ ảnh trong app.",
    "bodyEn": "Keep arrival, group messages, outfit, recap, dashboard, visibility and acceptance requirements distinct by role.",
    "capability": "reference",
    "linkedHref": "/payroll?tab=rules"
  },
  {
    "id": "QT-67",
    "group": "policy",
    "title": "Daily/Campaign, vắng, hủy, bất khả kháng và tái phạm",
    "titleEn": "Daily and campaign incidents and recurrence",
    "body": "Quản lý bản nội quy, mốc thời gian, loại ca, người chịu trách nhiệm, hồ sơ báo trước, PASS hợp lệ, ngoại lệ, số lần đã xác minh và lời giải trình. Xử lý sự cố theo từng vụ có bằng chứng; điều kiện tài chính phụ thuộc loại hợp đồng và duyệt HR/Legal/Finance.",
    "bodyEn": "Track notice, verified cancellation or absence, exceptional circumstances, evidence and reviewed recurrence by policy version.",
    "capability": "reference",
    "linkedHref": "/payroll?tab=rules"
  },
  {
    "id": "QT-68",
    "group": "policy",
    "title": "Ghi nhận giám sát chéo và tranh chấp",
    "titleEn": "Confidential cross-reporting and disputes",
    "body": "Form phản ánh riêng, loại/timestamp minh chứng, hạn tiếp nhận 24 giờ, hạn phản hồi 3 ngày làm việc theo bản nội quy, hạn bổ sung hồ sơ bất khả kháng 48 giờ, người duyệt, quyền xem, bảo mật danh tính và chống đếm trùng sự cố.",
    "bodyEn": "Use restricted evidence, report and response deadlines, exception documents, review history and duplicate prevention.",
    "capability": "reference",
    "linkedHref": "/payroll?tab=rules"
  },
  {
    "id": "QT-69",
    "group": "policy",
    "title": "Quy tắc chỉ số và quyền phân tích",
    "titleEn": "KPI rules and analytics permissions",
    "body": "Công thức, đơn vị, nguồn, múi giờ, mức chi tiết, phiên bản dữ liệu, người được xem, ngưỡng dữ liệu đủ và thời điểm khóa số liệu. Phân bổ GMV theo phiên phải kiểm soát trùng giữa nhiều Host/Trợ hoặc nhiều phân đoạn. Biểu đồ BI nâng cao đang HOLD.",
    "bodyEn": "Version formula, unit, source, grain, date, permissions and snapshot. Prevent double counting across staffing intervals.",
    "capability": "managed",
    "linkedHref": "/payroll?tab=rules"
  },
  {
    "id": "QT-70",
    "group": "policy",
    "title": "Enterprise và tích hợp theo quyền",
    "titleEn": "Enterprise, delegated access and authorized integrations",
    "body": "Team/thị trường/ngôn ngữ, SSO, duyệt nhiều cấp, ủy quyền tạm thời, SLA, hạn mức và nguồn tích hợp. Kênh hệ thống ngoài theo quyền API và có trạng thái ngắt kết nối. Thuộc mốc có điều kiện trong roadmap.",
    "bodyEn": "Track team, market, language, SSO, expiry, approval, service level and permitted providers.",
    "capability": "reference",
    "linkedHref": "/payroll?tab=rules"
  },
  {
    "id": "QT-71",
    "group": "policy",
    "title": "AI trong vận hành và AI Livestream",
    "titleEn": "AI operations and separate AI livestream",
    "body": "Quyền dùng dữ liệu tri thức/claims, chỉ số đã xác minh, nguồn, mức chắc chắn, mẫu Brand, xét duyệt bản nháp, hạn mức, đánh giá và nhật ký. AI Livestream Center được quy hoạch riêng; ADA OPS kiểm soát quyền đồng bộ và tiếp nhận kết quả.",
    "bodyEn": "Set allowed source data, permissions, confidence, human review, brand policy, quota and controlled service integration.",
    "capability": "reference",
    "linkedHref": "/payroll?tab=rules"
  }
] as const
