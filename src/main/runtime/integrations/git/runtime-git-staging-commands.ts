import type {
  GitStageWorktreeScope,
  GitStageWorktreeScopeReceipt
} from '../../../../shared/git/paths/git-stage-worktree-scope'
import {
  normalizeRuntimeGitRelativePath,
  requireRuntimeGitProvider,
  type RuntimeGitCommandHost
} from './runtime-git-command-target'
import { assertRuntimeReadWslDistroRunning } from './runtime-wsl-background-read-gate'
import { queryGitBlame } from '../../../git/source-control/blame/git-blame-query'
import type { GitBlameRequest, GitBlameResult } from '../../../../shared/git/blame/git-blame'
import { BoundedMap } from '../../../../shared/collections/bounded-map'
import type { ConflictResolution } from '../../../../shared/source-control/listing/source-control-entry-actions'
import type { BulkDiscardReply } from '../../../../shared/source-control/listing/source-control-discard-all-sequence'

import { getGitInlineSnapshot, applyGitInlineHunk } from '../../../git/source-control/inline-hunks'
import { requireReachableGitRoute } from '../../../providers/execution-host-provider-dispatch'
import type {
  GitInlineHunkAction,
  GitInlineSnapshot
} from '../../../../shared/git/diff/git-inline-hunks'

export class RuntimeGitStagingCommands {
  private readonly blameRequests = new BoundedMap<
    string,
    { sequence: number; abort: AbortController }
  >({
    maxEntries: 64,
    onEvict: (request) => request.abort.abort()
  })

  constructor(private readonly host: RuntimeGitCommandHost) {}

  async getRuntimeGitBlame(
    worktreeSelector: string,
    request: GitBlameRequest,
    client: string,
    signal?: AbortSignal
  ): Promise<GitBlameResult> {
    const key = JSON.stringify([client, request.channel])
    const previous = this.blameRequests.get(key)
    if (previous && previous.sequence >= request.sequence) {
      return {}
    }
    previous?.abort.abort()
    const abort = new AbortController()
    this.blameRequests.set(key, { sequence: request.sequence, abort })
    if (request.mode === 'cancel') {
      return {}
    }
    const combined = AbortSignal.any([
      abort.signal,
      AbortSignal.timeout(15000),
      ...(signal ? [signal] : [])
    ])
    const target = await (this.host.resolveRuntimeInlineGitTarget?.(worktreeSelector) ??
      this.host.resolveRuntimeGitTarget(worktreeSelector))
    requireReachableGitRoute(target.executionHostId)
    await assertRuntimeReadWslDistroRunning(target, target.localGitOptions?.wslDistro)
    combined.throwIfAborted()
    return queryGitBlame(
      target.worktree.path,
      {
        ...request,
        filePath: normalizeRuntimeGitRelativePath(request.filePath)
      },
      { ...target.localGitOptions, signal: combined, admissionTier: 'background' }
    )
  }

  async getRuntimeGitInlineSnapshot(
    worktreeSelector: string,
    filePath: string
  ): Promise<GitInlineSnapshot> {
    const target = await (this.host.resolveRuntimeInlineGitTarget?.(worktreeSelector) ??
      this.host.resolveRuntimeGitTarget(worktreeSelector))
    requireReachableGitRoute(target.executionHostId)
    await assertRuntimeReadWslDistroRunning(target, target.localGitOptions?.wslDistro)
    return getGitInlineSnapshot(
      target.worktree.path,
      normalizeRuntimeGitRelativePath(filePath),
      target.localGitOptions ?? {}
    )
  }

  async applyRuntimeGitInlineHunk(
    worktreeSelector: string,
    action: GitInlineHunkAction
  ): Promise<void> {
    const target = await (this.host.resolveRuntimeInlineGitTarget?.(worktreeSelector) ??
      this.host.resolveRuntimeGitTarget(worktreeSelector))
    requireReachableGitRoute(target.executionHostId)
    return applyGitInlineHunk(
      target.worktree.path,
      { ...action, filePath: normalizeRuntimeGitRelativePath(action.filePath) },
      target.localGitOptions ?? {}
    )
  }

  async stageRuntimeGitPath(worktreeSelector: string, filePath: string): Promise<{ ok: true }> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePath = normalizeRuntimeGitRelativePath(filePath)
    await requireRuntimeGitProvider(target).stageFile(target.worktree.path, relativePath)
    return { ok: true }
  }

  async resolveRuntimeGitConflict(
    worktreeSelector: string,
    filePath: string,
    resolution: ConflictResolution
  ): Promise<{ ok: true }> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePath = normalizeRuntimeGitRelativePath(filePath)
    await requireRuntimeGitProvider(target).resolveConflict(
      target.worktree.path,
      relativePath,
      resolution
    )
    return { ok: true }
  }

  async unstageRuntimeGitPath(worktreeSelector: string, filePath: string): Promise<{ ok: true }> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePath = normalizeRuntimeGitRelativePath(filePath)
    await requireRuntimeGitProvider(target).unstageFile(target.worktree.path, relativePath)
    return { ok: true }
  }

  async bulkStageRuntimeGitPaths(
    worktreeSelector: string,
    filePaths: string[],
    scope?: GitStageWorktreeScope
  ): Promise<{ ok: true } & Partial<GitStageWorktreeScopeReceipt>> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePaths = filePaths.map((path) => normalizeRuntimeGitRelativePath(path))
    // Why: every provider throws when its host did not run the scoped stage, so success is a receipt.
    await requireRuntimeGitProvider(target).bulkStageFiles(
      target.worktree.path,
      relativePaths,
      scope
    )
    return scope ? { ok: true, stagedScope: scope } : { ok: true }
  }

  async bulkUnstageRuntimeGitPaths(
    worktreeSelector: string,
    filePaths: string[]
  ): Promise<{ ok: true }> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePaths = filePaths.map((path) => normalizeRuntimeGitRelativePath(path))
    await requireRuntimeGitProvider(target).bulkUnstageFiles(target.worktree.path, relativePaths)
    return { ok: true }
  }

  async bulkDiscardRuntimeGitPaths(
    worktreeSelector: string,
    filePaths: string[],
    stagedPaths?: string[]
  ): Promise<{ ok: true } & BulkDiscardReply> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const provider = requireRuntimeGitProvider(target)
    if (stagedPaths) {
      const relativeStagedPaths = stagedPaths.map((path) => normalizeRuntimeGitRelativePath(path))
      const result = await provider.discardStagedChanges(target.worktree.path, relativeStagedPaths)
      return { ok: true, discardedStaged: true, ...result }
    }
    const relativePaths = filePaths.map((path) => normalizeRuntimeGitRelativePath(path))
    const { refused } = await provider.bulkDiscardChanges(target.worktree.path, relativePaths)
    return {
      ok: true,
      refused: refused.map(({ path, reason }) => ({
        path: filePaths[relativePaths.indexOf(path)],
        reason
      }))
    }
  }

  async discardRuntimeGitPath(worktreeSelector: string, filePath: string): Promise<{ ok: true }> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePath = normalizeRuntimeGitRelativePath(filePath)
    await requireRuntimeGitProvider(target).discardChanges(target.worktree.path, relativePath)
    return { ok: true }
  }
}
