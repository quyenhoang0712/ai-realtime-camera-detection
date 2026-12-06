import type { Lang } from '../../i18n'

const lines = {
  typo: [['Khoan, để tôi chỉ chỗ này.', 'Wait, let me show you.'], ['Suýt đúng rồi!', 'Almost had it!']],
  repeat: [['Hừm… nhìn kỹ phần này nhé.', 'Hmph… take a closer look here.'], ['Thử lại cùng tôi nhé.', 'One more try, together.']],
  clear: [['Ơ này! Nhà của tôi!', 'Hey! My house!'], ['Tôi vừa dọn xong mà!', 'I just tidied up!']],
  poke: [['Này! Tôi đâu phải nút bấm!', 'Hey! I’m not a button!'], ['Bắt được tôi rồi. Cho tôi nghỉ tí!', 'You got me. Give me a breather!']],
  proud: [['Cũng khá đấy!', 'Nicely done!'], ['Chuẩn rồi đấy.', 'Right on target.']],
  lesson: [['Hừm… học trò của tôi có khác.', 'Hmph… that’s my student.'], ['Bài này bạn làm tốt đấy!', 'You nailed that lesson!']],
  help: [['Được rồi, tập trung nhé.', 'All right, let’s focus.'], ['Tôi ở đây. Mình làm từng bước nhé.', 'I’m here. One step at a time.']],
  back: [['Cuối cùng cũng quay lại. Chào nhé!', 'Back at last. Well, hello!'], ['Tôi có đợi đâu… chào bạn.', 'I wasn’t waiting… hey there.']],
  rest: [['Tôi chợp mắt chút nhé.', 'I’m resting my pixels.'], ['Khẽ thôi nhé…', 'A little quiet, please…']],
  idle: [['Tôi đi dạo đây.', 'I’m taking a stroll.'], ['Để tôi ngó quanh một chút.', 'Time for a look around.']],
} as const

export class PipDialogue {
  private counts = new Map<keyof typeof lines, number>()
  next(topic: keyof typeof lines, lang: Lang) {
    const count = this.counts.get(topic) ?? 0
    this.counts.set(topic, count + 1)
    const pool = lines[topic]
    return pool[count % pool.length][lang === 'vi' ? 0 : 1]
  }
}
