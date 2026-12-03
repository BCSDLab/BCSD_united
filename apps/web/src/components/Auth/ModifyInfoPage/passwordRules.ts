export const PASSWORD_REGEX =
  /^(?=.*[A-Za-z])(?=.*\d)(?=.*[!@#$%^&*()\-_=+{}[\]|;:'",.<>/?`~\\])[A-Za-z\d!@#$%^&*()\-_=+{}[\]|;:'",.<>/?`~\\]{8,}$/;

export function validatePassword(password: string): string | true {
  if (password.length < 6 || password.length > 18) {
    return '비밀번호는 6자 이상 18자 이하여야 합니다.';
  }
  if (password.includes(' ')) return '비밀번호에 공백은 허용되지 않습니다.';
  if (!PASSWORD_REGEX.test(password)) {
    return '비밀번호는 영문자, 숫자, 특수문자를 각각 하나 이상 포함해야 합니다.';
  }

  return true;
}
