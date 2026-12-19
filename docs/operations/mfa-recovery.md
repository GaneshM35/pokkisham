# Lost-authenticator recovery

Pokkisham does not issue recovery codes, and Family Admins cannot reset another
person’s authenticator. Recovery is an operator process outside the apps.

## If one authenticator remains

The user signs in, verifies the remaining authenticator, removes the lost
factor in Settings, and enrolls a replacement. A second authenticator is
recommended for this reason.

## If every authenticator is lost

1. The user contacts the operator out of band.
2. The operator verifies identity with a pre-agreed process. Access to the
   email inbox, or knowledge of the password, is not enough.
3. A second person approves the reset.
4. On the development project only, an operator runs
   `scripts/reset-mfa-factors.mjs` with the service role key in the operator
   environment. The script deletes that user’s MFA factors and writes an audit
   row with the operator, approver, time and reason. It does not print secrets.
5. The user signs in, or completes password recovery if needed.
6. Family data stays unavailable until the user enrolls and verifies a new
   authenticator.
7. The user is advised to enroll a second authenticator.

Deleting factors does not grant family access. Production recovery is not
enabled by this script.
