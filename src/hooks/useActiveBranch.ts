import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useAuth } from "../context/AuthContext"
import { authApi, branchesApi, type BranchDto, type MyBranchDto } from "../lib/api/identity"
import {
  BRANCH_CHANGE_EVENT,
  clearActiveBranchId,
  getActiveBranchId,
  setActiveBranchId,
} from "../lib/branch"

/**
 * Resolves which branch staff screens operate on (BR-05).
 * - Branch Manager / Cashier / Barista: the branch they activated at sign-in (step 2). They may switch
 *   to another branch only while a shift is scheduled there — the server checks that too.
 * - Brand Admin: may pick any branch of their tenant (session).
 * - Super Admin: no branch scope.
 */
export function useActiveBranch() {
  const { user, role, applySession } = useAuth()
  const [sessionId, setSessionId] = useState<string | null>(() => getActiveBranchId())

  useEffect(() => {
    const sync = () => setSessionId(getActiveBranchId())
    window.addEventListener(BRANCH_CHANGE_EVENT, sync)
    return () => window.removeEventListener(BRANCH_CHANGE_EVENT, sync)
  }, [])

  const locked = role === "branchManager" || role === "cashier" || role === "barista"
  const canSwitch = role === "brandAdmin"

  // The branches of the account: the scheduled ones for staff, all of the brand for the brand admin.
  const myBranches = useQuery({
    queryKey: ["my-branches", user?.id],
    queryFn: authApi.myBranches,
    enabled: locked && !!user,
    staleTime: 60_000,
    retry: 1,
  })

  const branchList = useQuery({
    queryKey: ["branches", "active", role, user?.branchId],
    queryFn: branchesApi.listActive,
    enabled: canSwitch && !!user,
    staleTime: 60_000,
    retry: 1,
  })

  // Drop a Brand Admin session pick if it is not in this tenant's list.
  useEffect(() => {
    if (!canSwitch || !sessionId || !branchList.data) return
    if (!branchList.data.some((b) => b.id === sessionId)) clearActiveBranchId()
  }, [canSwitch, sessionId, branchList.data])

  // Staff start at the branch of the account until they activate another one.
  useEffect(() => {
    if (!locked || !user?.branchId) return
    if (!getActiveBranchId()) setActiveBranchId(user.branchId)
  }, [locked, user?.branchId])

  const staffBranches: MyBranchDto[] = myBranches.data ?? []
  const branches: BranchDto[] = canSwitch ? branchList.data ?? [] : []

  const branchId = canSwitch ? sessionId : locked ? (sessionId ?? user?.branchId ?? null) : null

  const branch = useMemo<BranchDto | null>(() => {
    if (!branchId) return null
    if (canSwitch) return branches.find((b) => b.id === branchId) ?? null
    const mine = staffBranches.find((b) => b.id === branchId)
    if (!mine) return null
    return {
      id: mine.id,
      name: mine.name,
      address: mine.address,
      phone: null,
      openingTime: null,
      closingTime: null,
      status: "Active",
      createdAtUtc: "",
      updatedAtUtc: null,
    }
  }, [branchId, canSwitch, branches, staffBranches])

  /** Switching branch for staff reissues the token, so every service sees the new branch. */
  const switchBranch = useMutation({
    mutationFn: async (id: string) => {
      const session = await authApi.activateBranch(id)
      return session
    },
    onSuccess: (session) => {
      setActiveBranchId(session.user.branchId ?? "")
      applySession(session.user)
    },
  })

  async function select(id: string) {
    if (locked) {
      if (!staffBranches.some((b) => b.id === id)) return
      await switchBranch.mutateAsync(id)
      return
    }
    if (!canSwitch) return
    if (branches.length > 0 && !branches.some((b) => b.id === id)) return
    setActiveBranchId(id)
  }

  function clear() {
    if (!canSwitch) return
    clearActiveBranchId()
  }

  return {
    branchId,
    branch,
    branches: canSwitch ? branches : staffBranches.map((b) => ({ id: b.id, name: b.name, address: b.address })),
    /** The branches of the account with the next shift (staff only). */
    myBranches: staffBranches,
    branchesLoading: canSwitch ? branchList.isPending : myBranches.isPending,
    canSwitch,
    locked,
    /** Staff may switch when they are scheduled at more than one branch. */
    staffCanSwitch: locked && staffBranches.length > 1,
    switching: switchBranch.isPending,
    needsSelection: canSwitch && !branchId,
    select,
    clear,
  }
}
