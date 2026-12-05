export class AuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthError'
  }
}

/** The OP refused the grant or the refresh token: the session is over. */
export class AuthRejectedError extends AuthError {
  constructor(message = 'Your session ended. Sign in again to continue.') {
    super(message)
    this.name = 'AuthRejectedError'
  }
}

/** The account exists but may not use the casino (`error=access_denied`). */
export class SignInDeniedError extends AuthError {
  constructor() {
    super("This account can't use Legacy Casino. Ask an admin to turn casino access on.")
    this.name = 'SignInDeniedError'
  }
}
