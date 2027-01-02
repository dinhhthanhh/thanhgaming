import type { BuiltinGameKey } from '@thanhgaming/contracts';
import { BookOpen, ChevronDown } from 'lucide-react';

const rules = {
  caro: [
    'Hai người lần lượt đặt X hoặc O vào ô trống. Nối đủ số quân theo luật phòng trên một hàng ngang, dọc hoặc chéo để thắng.',
    'Ô viền sáng là nước gần nhất. Nếu bàn kín mà chưa ai tạo được hàng thắng, ván đấu hòa.',
  ],
  'co-ca-ngua': [
    'Chọn màu rồi tung xúc xắc. Ra 1 hoặc 6 để đưa ngựa ra sân và được tung thêm. Bạn chỉ có thể đi những ngựa đang sáng.',
    'Không nhảy qua quân khác. Đáp đúng ô đối thủ để đá ngựa về chuồng và được tung tiếp. Đi hết vòng rồi xếp đủ ngựa vào các ô đích viền vàng.',
  ],
  uno: [
    'Đánh lá trùng màu, số hoặc ký hiệu với lá trên bàn, hoặc dùng lá đổi màu. Ai hết bài trước sẽ thắng.',
    'Nếu rút được lá phù hợp, bạn có thể đánh ngay lá đó hoặc giữ lại. Khi phòng cho phép cộng dồn, dùng +2 hoặc +4 để chặn +2, chỉ dùng +4 để chặn +4.',
    'Lá cấm lượt bỏ qua người kế tiếp. Lá đảo chiều đổi hướng chơi, với hai người thì bạn được đi tiếp.',
  ],
  'exploding-kittens': [
    'Dùng các lá sáng nếu muốn, rồi rút bài để kết thúc lượt. Rút trúng Mèo Nổ sẽ tự dùng Gỡ bom nếu có. Chọn nơi giấu lại bom. Người sống sót cuối cùng thắng.',
    'Hai lá mèo giống nhau hoặc một lá Xin bài giúp lấy một lá từ đối thủ. Nhìn trước cho bạn xem tối đa ba lá sắp rút. Xào bài thay đổi thứ tự chồng bài.',
    'Bỏ lượt giúp tránh một lần rút. Tấn công chuyển lượt cho người kế tiếp. Nếu phòng bật lá Không!, bạn có thể chặn một hành động hoặc chặn lại lá Không! khác.',
  ],
  'draw-and-guess': [
    'Đến lượt vẽ, chọn một trong ba từ rồi dùng nét vẽ để gợi ý. Đừng viết đáp án lên tranh hoặc gửi vào trò chuyện.',
    'Mỗi gạch là một chữ cái, mỗi cụm cách nhau là một tiếng. Bạn có thể gõ có dấu, không dấu hoặc viết liền. Đoán càng sớm càng được nhiều điểm.',
    'Người vẽ nhận tối đa 100, 125 hoặc 150 điểm theo mức Dễ, Trung bình hoặc Khó. Mức Khó có thành ngữ, tục ngữ, ca dao và tình huống vui. Khi vẽ, máy chọn từ Dễ có tranh mẫu. Tổng điểm cao nhất sau các vòng sẽ thắng.',
  ],
  'sliding-puzzle': [
    'Chạm ô cạnh khoảng trống hoặc vuốt theo hướng muốn trượt. Trên máy tính, dùng phím mũi tên hoặc W, A, S, D.',
    'Xếp số tăng dần từ trái sang phải, từ trên xuống dưới. Để trống góc dưới bên phải. Xếp lại từ đầu không đặt lại đồng hồ.',
  ],
  'pikachu-matching': [
    'Nối hai hình giống nhau qua các ô trống bằng đường ngang, dọc với tối đa hai góc rẽ. Đường nối được đi vòng ngoài bàn.',
    'Chạm lại một ô để bỏ chọn. Gợi ý sẽ đánh dấu một cặp. Khi bí đường, bàn tự đảo nếu còn lượt. Dọn sạch bàn càng nhanh càng tốt.',
  ],
  'flappy-bird': [
    'Chạm vào khung trời hoặc nhấn phím cách hay mũi tên lên để vỗ cánh. Thả tay để chim hạ dần.',
    'Mỗi cặp ống vượt qua được một điểm. Chạm ống, trần hoặc mặt đất sẽ kết thúc lượt. Điểm được gửi tự động khi hết giờ.',
  ],
  'block-blast': [
    'Kéo khối lên bàn hoặc chọn khối rồi chạm ô đặt góc trên bên trái. Đặt hết ba khối để mở khay mới.',
    'Lấp kín hàng ngang hoặc cột dọc để xóa và ghi điểm. Xóa liên tiếp để tăng thưởng. Điểm tự gửi khi hết giờ hoặc không còn chỗ đặt.',
  ],
} satisfies Record<BuiltinGameKey, readonly string[]>;

export function GameGuide({ gameKey }: { readonly gameKey: string }) {
  if (!Object.hasOwn(rules, gameKey)) return null;
  return (
    <details className="group rounded-xl bg-indigo-400/5 text-sm">
      <summary className="flex min-h-10 list-none items-center gap-2 px-3 font-semibold text-indigo-200 [&::-webkit-details-marker]:hidden">
        <BookOpen className="size-4" /> Cách chơi
        <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <ul className="list-disc space-y-2 pb-3 pl-8 pr-4 leading-relaxed text-slate-200 marker:text-indigo-300">
        {rules[gameKey as BuiltinGameKey].map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
    </details>
  );
}
