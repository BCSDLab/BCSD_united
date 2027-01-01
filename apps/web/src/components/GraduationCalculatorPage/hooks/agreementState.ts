import { isHttpError } from 'interfaces/APIError';
import type { LanguageCode } from 'static/language';
import { getErrorStatus } from 'utils/ts/httpError';

export const agreementMessages = {
  'ko-KR': {
    title: '졸업학점 계산 동의',
    checking: '동의 여부를 확인하고 있어요.',
    required: '졸업학점을 계산하려면 학적 정보를 저장한 뒤 아래 항목에 동의해 주세요.',
    unavailable: '동의 여부를 확인하지 못했어요. 잠시 후 다시 확인해 주세요.',
    checkAgain: '동의 상태 다시 확인',
    confirm: '졸업학점 계산을 위해 내 학적 정보로 계산 자료를 생성하는 데 동의합니다.',
    agree: '동의하고 학점 계산하기',
    submitting: '동의 저장 중...',
    missingInfo: '동의를 저장하지 못했어요. 학번과 학과를 저장한 뒤 다시 시도해 주세요.',
    legacy: '기존 학점 자료가 있지만 초기화 상태가 없어 동의를 진행할 수 없어요. 고객센터에 문의해 주세요.',
    unauthorized: '로그인 상태를 확인할 수 없어요. 다시 로그인한 뒤 학점 상태를 확인해 주세요.',
    transient:
      '동의 저장 결과를 확인하지 못했어요. 입력 내용은 유지됩니다. 먼저 동의 상태를 다시 확인한 뒤, 필요하면 동의를 다시 시도해 주세요.',
  },
  'en-US': {
    title: 'Graduation credit calculation consent',
    checking: 'Checking your consent status.',
    required: 'Save your academic information, then give consent below to calculate your credits.',
    unavailable: 'Could not verify your consent status. Please check again later.',
    checkAgain: 'Check consent status again',
    confirm: 'I agree to create graduation credit calculations using my academic information.',
    agree: 'Agree and calculate credits',
    submitting: 'Saving consent...',
    missingInfo: 'Consent could not be saved. Save your student number and department, then try again.',
    legacy: 'Existing credit records have no initialization status. Consent cannot proceed; please contact support.',
    unauthorized: 'Your sign-in could not be verified. Sign in again, then check your credits.',
    transient:
      'Could not confirm whether consent was saved. Your inputs are preserved. Check consent status first, then retry consent if needed.',
  },
  'zh-Hans': {
    title: '毕业学分计算授权',
    checking: '正在确认授权状态。',
    required: '请先保存学籍信息并在下方授权，以计算毕业学分。',
    unavailable: '无法确认授权状态，请稍后重试。',
    checkAgain: '重新确认授权状态',
    confirm: '我同意使用我的学籍信息生成毕业学分计算数据。',
    agree: '同意并计算学分',
    submitting: '正在保存授权…',
    missingInfo: '授权未保存。请先保存学号和院系，然后重试。',
    legacy: '已有学分数据但缺少初始化记录，无法继续授权。请联系客服。',
    unauthorized: '无法验证登录状态。请重新登录后确认授权状态。',
    transient: '无法确认授权是否已保存。输入内容已保留。请先重新确认授权状态，必要时再提交。',
  },
  'ja-JP': {
    title: '卒業単位の計算への同意',
    checking: '同意状況を確認しています。',
    required: '卒業単位を計算するには、学籍情報を保存してから下の項目に同意してください。',
    unavailable: '同意状況を確認できませんでした。しばらくしてから再度確認してください。',
    checkAgain: '同意状況を再確認',
    confirm: '学籍情報を使って卒業単位の計算データを作成することに同意します。',
    agree: '同意して単位を計算',
    submitting: '同意を保存しています…',
    missingInfo: '同意を保存できませんでした。学籍番号と学科を保存してから再度お試しください。',
    legacy: '単位データはありますが初期化の記録がありません。サポートにお問い合わせください。',
    unauthorized: 'ログイン状態を確認できません。再度ログインして同意状況を確認してください。',
    transient:
      '同意が保存されたか確認できません。入力内容は保持されます。先に同意状況を確認し、必要な場合のみ再送してください。',
  },
  'mn-MN': {
    title: 'Төгсөлтийн кредит тооцох зөвшөөрөл',
    checking: 'Зөвшөөрлийн төлөвийг шалгаж байна.',
    required: 'Төгсөлтийн кредитээ тооцуулахын тулд сургалтын мэдээллээ хадгалаад доор зөвшөөрөл өгнө үү.',
    unavailable: 'Зөвшөөрлийн төлөвийг шалгаж чадсангүй. Түр хүлээгээд дахин шалгана уу.',
    checkAgain: 'Зөвшөөрлийн төлөвийг дахин шалгах',
    confirm: 'Сургалтын мэдээллээр минь төгсөлтийн кредит тооцох өгөгдөл үүсгэхийг зөвшөөрч байна.',
    agree: 'Зөвшөөрч, кредит тооцох',
    submitting: 'Зөвшөөрлийг хадгалж байна…',
    missingInfo: 'Зөвшөөрлийг хадгалж чадсангүй. Оюутны дугаар болон тэнхимээ хадгалаад дахин оролдоно уу.',
    legacy: 'Кредитийн өгөгдөл байгаа боловч анхны бүртгэл алга. Тусламжийн төвд хандана уу.',
    unauthorized: 'Нэвтэрсэн эсэхийг шалгаж чадсангүй. Дахин нэвтэрч зөвшөөрлийн төлөвийг шалгана уу.',
    transient:
      'Зөвшөөрөл хадгалагдсан эсэх нь тодорхойгүй байна. Оруулсан мэдээлэл хэвээр байна. Эхлээд төлөвийг шалгаад шаардлагатай бол дахин илгээнэ үү.',
  },
  'uz-Latn': {
    title: 'Bitiruv kreditlarini hisoblashga rozilik',
    checking: 'Rozilik holati tekshirilmoqda.',
    required:
      'Bitiruv kreditlarini hisoblash uchun avval o‘qish ma’lumotlaringizni saqlang, keyin quyida rozilik bering.',
    unavailable: 'Rozilik holatini tekshirib bo‘lmadi. Birozdan keyin qayta tekshiring.',
    checkAgain: 'Rozilik holatini qayta tekshirish',
    confirm: 'O‘qish ma’lumotlarim asosida bitiruv kreditlarini hisoblash uchun ma’lumot yaratishga roziman.',
    agree: 'Rozilik berish va kreditlarni hisoblash',
    submitting: 'Rozilik saqlanmoqda…',
    missingInfo: 'Rozilik saqlanmadi. Talaba raqami va kafedrani saqlab, qayta urinib ko‘ring.',
    legacy: 'Kredit ma’lumotlari mavjud, lekin boshlang‘ich qayd yo‘q. Yordam xizmatiga murojaat qiling.',
    unauthorized: 'Hisobga kirganingiz tasdiqlanmadi. Qayta kirib, rozilik holatini tekshiring.',
    transient:
      'Rozilik saqlanganini tasdiqlab bo‘lmadi. Kiritgan ma’lumotlaringiz saqlanib turibdi. Avval holatni tekshiring, zarur bo‘lsagina qayta yuboring.',
  },
  'my-MM': {
    title: 'ဘွဲ့ရရန် လိုအပ်သော ခရက်ဒစ် တွက်ချက်ခွင့်',
    checking: 'သဘောတူညီမှု အခြေအနေကို စစ်ဆေးနေပါသည်။',
    required: 'ခရက်ဒစ်တွက်ရန် ကျောင်းသားအချက်အလက်ကို သိမ်းဆည်းပြီး အောက်တွင် သဘောတူပါ။',
    unavailable: 'သဘောတူညီမှု အခြေအနေကို မစစ်ဆေးနိုင်ပါ။ ခဏကြာမှ ပြန်စစ်ပါ။',
    checkAgain: 'သဘောတူညီမှု အခြေအနေကို ပြန်စစ်ရန်',
    confirm: 'ကျွန်ုပ်၏ ကျောင်းသားအချက်အလက်ဖြင့် ဘွဲ့ရရန် လိုအပ်သော ခရက်ဒစ်တွက်ချက်မှု ဒေတာကို ဖန်တီးရန် သဘောတူပါသည်။',
    agree: 'သဘောတူပြီး ခရက်ဒစ်တွက်ရန်',
    submitting: 'သဘောတူညီမှုကို သိမ်းဆည်းနေပါသည်…',
    missingInfo: 'သဘောတူညီမှုကို မသိမ်းဆည်းနိုင်ပါ။ ကျောင်းသားအမှတ်နှင့် ဌာနကို သိမ်းဆည်းပြီး ပြန်ကြိုးစားပါ။',
    legacy: 'ခရက်ဒစ်ဒေတာ ရှိသော်လည်း စတင်မှတ်တမ်း မရှိပါ။ အကူအညီဌာနကို ဆက်သွယ်ပါ။',
    unauthorized: 'အကောင့်ဝင်ထားကြောင်း အတည်မပြုနိုင်ပါ။ ပြန်ဝင်ပြီး သဘောတူညီမှု အခြေအနေကို စစ်ဆေးပါ။',
    transient: 'သဘောတူညီမှုကို သိမ်းဆည်းပြီးကြောင်း အတည်မပြုနိုင်ပါ။ ဖြည့်ထားသည့်အချက်အလက်များ မပျောက်ပါ။ အခြေအနေကို အရင်စစ်ပြီး လိုမှသာ ပြန်ပို့ပါ။',
  },
} as const satisfies Record<LanguageCode, Record<string, string>>;

export type AgreementFailure = 'missingInfo' | 'legacy' | 'unauthorized' | 'transient';

/** 같은 세션에서 확인한 동의는 재조회 실패가 일시적인 경우에만 유지한다. */
export function hasCurrentAgreement(isLoggedIn: boolean, agreed: boolean | undefined, error: unknown): boolean {
  if (!isLoggedIn || agreed !== true) return false;
  if (!error) return true;
  const status = getErrorStatus(error);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500;

  return isHttpError(error) && (error.code === 'TIMEOUT' || error.code === 'NETWORK_ERROR');
}

export function classifyAgreementFailure(error: unknown): AgreementFailure {
  const status = getErrorStatus(error);
  if (status === 404) return 'missingInfo';
  if (status === 409) return 'legacy';
  if (status === 401 || status === 403) return 'unauthorized';

  // 500·시간 초과·연결 종료만으로는 동의 저장 여부를 판단할 수 없다.
  return 'transient';
}

export function agreementReadFailure(error: unknown): 'unauthorized' | 'legacy' | 'unavailable' {
  const type = classifyAgreementFailure(error);

  return type === 'unauthorized' || type === 'legacy' ? type : 'unavailable';
}
