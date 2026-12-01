/**
 * Sign-in step 2 (BR-05 / BR-12): after the credentials are accepted, the staff member picks the branch of
 * this device. The flag keeps the sign-in screen open while that choice is open — without it the app guard
 * would send the person straight to their home page and the choice would be skipped.
 */

const KEY = "aicos.branchSelectionPending"

export function isBranchSelectionPending(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}

export function setBranchSelectionPending(pending: boolean) {
  try {
    if (pending) sessionStorage.setItem(KEY, "1")
    else sessionStorage.removeItem(KEY)
  } catch {
    /* private mode: the screen still works, only the guard would redirect early */
  }
}
