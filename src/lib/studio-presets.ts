import type { FactoryProductionMode } from "../types/novel.ts";

export interface StudioGenrePreset {
  id: string;
  label: string;
  genre: string;
  targetWords: number;
  minWords: number;
  maxWords: number;
  structureTemplate: string;
  productionMode: FactoryProductionMode;
  tone: string;
  styleGuide: string;
  bannedPhrases: string[];
}

export const STUDIO_GENRE_PRESETS: readonly StudioGenrePreset[] = [
  {
    id: "tien-hiep",
    label: "Tiên hiệp / Huyền huyễn",
    genre: "Huyền Huyễn",
    targetWords: 2800,
    minWords: 2000,
    maxWords: 4000,
    structureTemplate: "## 1, ## 2, ## 3",
    productionMode: "economy",
    tone: "Hào sảng, có nhịp tích lũy – bùng nổ, giữ vững hệ thống cảnh giới và xưng hô cổ phong",
    styleGuide:
      "Ngôi thứ ba giới hạn. Câu văn dứt khoát ở cảnh giao tranh, giàu không khí ở cảnh tu luyện và bế quan. Không lạm dụng giải thích cơ chế tu luyện kiểu bảng thông số.",
    bannedPhrases: [
      "không khỏi hít một hơi khí lạnh",
      "ánh mắt lóe lên tia hàn quang",
      "khóe miệng nhếch lên một nụ cười tà mị",
      "trong lòng dâng lên sóng to gió lớn",
      "như thể nhìn thấu tất cả",
      "thời gian dường như ngưng đọng",
    ],
  },
  {
    id: "do-thi",
    label: "Đô thị / Tâm lý",
    genre: "Đô Thị",
    targetWords: 2200,
    minWords: 1500,
    maxWords: 3200,
    structureTemplate: "## 1, ## 2, ## 3",
    productionMode: "economy",
    tone: "Tối giản, đời thường, tiết chế tính từ, nhấn mạnh đối thoại ngầm ý và tâm lý nhân vật",
    styleGuide:
      "Ngôi thứ ba gần gũi. Ưu tiên hành động nhỏ, chi tiết không gian đô thị Việt Nam chân thực thay vì nói thẳng cảm xúc nhân vật.",
    bannedPhrases: [
      "trái tim như bị bóp nghẹt",
      "tim đập thình thịch",
      "nước mắt lặng lẽ rơi xuống",
      "không gian bỗng trở nên tĩnh lặng đến đáng sợ",
      "bỗng nhiên cảm thấy một dự cảm chẳng lành",
      "cô không biết rằng",
    ],
  },
  {
    id: "trinh-tham",
    label: "Trinh thám / Hồ sơ",
    genre: "Trinh Thám",
    targetWords: 2500,
    minWords: 1800,
    maxWords: 3500,
    structureTemplate: "## 1, ## 2, ## 3",
    productionMode: "studio-quality",
    tone: "Lạnh, sắc bén, giàu manh mối vật chứng, nhịp điều tra dồn dần về cuối chương",
    styleGuide:
      "Giữ tính công bằng với độc giả: manh mối quan trọng phải được gieo tự nhiên trong cảnh trước khi suy luận. Mô tả hiện trường gọn, chuẩn xác, tránh suy đoán mơ hồ.",
    bannedPhrases: [
      "một tia linh cảm lóe lên",
      "bức màn bí mật dần hé mở",
      "sự thật đằng sau tất cả",
      "mọi thứ dường như đã được sắp đặt",
      "bóng tối nuốt chửng",
      "nụ cười đầy ẩn ý",
    ],
  },
  {
    id: "lich-su",
    label: "Lịch sử / Gia tộc",
    genre: "Lịch Sử",
    targetWords: 2600,
    minWords: 1800,
    maxWords: 3800,
    structureTemplate: "## 1, ## 2, ## 3",
    productionMode: "studio-quality",
    tone: "Trầm ổn, trang nhã, tôn trọng tôn ti gia tộc, xưng hô đúng thứ bậc và bối cảnh thời đại",
    styleGuide:
      "Chú trọng lễ nghi, phong tục, trang phục và nhịp sinh hoạt thời đại. Xung đột quyền lực ngầm thể hiện qua lời ăn tiếng nói và lựa chọn có cái giá.",
    bannedPhrases: [
      "trầm ngâm một hồi lâu",
      "trong mắt hiện lên vẻ phức tạp",
      "vận mệnh đã định",
      "khẽ thở dài một tiếng",
      "bầu không khí căng như dây đàn",
      "thâm sâu khó lường",
    ],
  },
  {
    id: "khoa-huyen",
    label: "Khoa huyễn",
    genre: "Khoa Huyễn",
    targetWords: 2500,
    minWords: 1800,
    maxWords: 3800,
    structureTemplate: "## 1, ## 2, ## 3",
    productionMode: "economy",
    tone: "Sáng rõ, giàu tư duy hệ thống nhưng giữ trọng tâm con người giữa công nghệ",
    styleGuide:
      "Thuật ngữ kỹ thuật dùng tiết chế và nhất quán theo Glossary. Tránh nhồi thuyết minh dài; để công nghệ thể hiện tác động qua tình huống và lựa chọn đạo đức.",
    bannedPhrases: [
      "vượt xa nhận thức của nhân loại",
      "công nghệ bí ẩn không thể lý giải",
      "tiếng bíp lạnh lẽo vang lên",
      "bộ não hoạt động hết công suất",
      "hệ thống dường như có ý thức riêng",
      "một kỷ nguyên mới bắt đầu",
    ],
  },
  {
    id: "ky-ao",
    label: "Kỳ ảo / Cổ phong",
    genre: "Kỳ Ảo",
    targetWords: 2500,
    minWords: 1500,
    maxWords: 4000,
    structureTemplate: "## 1, ## 2, ## 3",
    productionMode: "economy",
    tone: "Giàu hình ảnh, tiết chế tính từ, có chiều sâu thần thoại và không khí huyền bí",
    styleGuide:
      "Mỗi cảnh neo bằng một hình ảnh/âm thanh chủ đạo. Luật phép và cái giá của năng lực phải nhất quán xuyên suốt các Arc.",
    bannedPhrases: [
      "không khỏi rùng mình",
      "bóng tối nuốt chửng",
      "ánh mắt sâu thẳm như màn đêm",
      "một luồng sức mạnh vô hình",
      "cảm giác kỳ lạ dâng lên trong lòng",
      "dường như có điều gì đó sắp xảy ra",
    ],
  },
] as const;

export function getStudioPresetById(id: string): StudioGenrePreset | undefined {
  return STUDIO_GENRE_PRESETS.find((preset) => preset.id === id);
}

