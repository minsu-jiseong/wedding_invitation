import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAccountNumber } from '../accounts-admin.js';

// 시험용 가짜 번호입니다.
test('숫자만 넣은 계좌번호는 은행 이름과 자릿수가 맞을 때만 은행별 표기로 하이픈을 넣는다', () => {
  assert.equal(formatAccountNumber('하나은행', '12345678901234'), '123-456789-01234');
  assert.equal(formatAccountNumber('KB국민은행', '12345678901234'), '123456-78-901234');
  assert.equal(formatAccountNumber('신한', '123456789012'), '123-456-789012');
  assert.equal(formatAccountNumber('우리은행', '1234567890123'), '1234-567-890123');
  assert.equal(formatAccountNumber('농협', '1234567890123'), '123-4567-8901-23');
  assert.equal(formatAccountNumber('NH농협은행', '123 4567 8901 23'), '123-4567-8901-23');
  assert.equal(formatAccountNumber('카카오뱅크', '1234567890123'), '1234-56-7890123');
  assert.equal(formatAccountNumber('IBK기업은행', '12345678901234'), '123-456789-01-234');
});

test('표에 없는 은행·자릿수, 하이픈이 있는 번호, 애매한 이름은 그대로 둔다', () => {
  assert.equal(formatAccountNumber('하나은행', '1234567890'), '1234567890');
  assert.equal(formatAccountNumber('지역농협', '12345678901234'), '12345678901234');
  assert.equal(formatAccountNumber('지역농협', '1234567890123'), '1234567890123');
  assert.equal(formatAccountNumber('토스뱅크', '123456789012'), '123456789012');
  assert.equal(formatAccountNumber('하나은행', '123-4567-8901234'), '123-4567-8901234');
  assert.equal(formatAccountNumber('', '12345678901234'), '12345678901234');
  assert.equal(formatAccountNumber('kbank', '123456789012'), '123456789012');
  assert.equal(formatAccountNumber('하나은행', ''), '');
});
