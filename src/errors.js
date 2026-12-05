'use strict';
// Errors with a plain message and an internal rule code.
// The code is for tests and logs. Volunteers see only the message.

class FbError extends Error {
  constructor(code, message, exitCode = 2) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

// Bad input or usage. Exit code 2.
class InputError extends FbError {
  constructor(code, message) {
    super(code, message, 2);
  }
}

// A stock rule blocked the action. Exit code 1.
class RuleError extends FbError {
  constructor(code, message) {
    super(code, message, 1);
  }
}

module.exports = { FbError, InputError, RuleError };
