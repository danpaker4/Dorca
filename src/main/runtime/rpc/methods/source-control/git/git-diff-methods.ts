import { defineMethod } from '../../../core'
import {
  remoteRpcContentBudget,
  remoteRpcResultExceedsContentBudget
} from '../../../../../../shared/remote-runtime/rpc/remote-rpc-content-budget'
import { toRemoteGitDiffReply } from '../../../../../../shared/git/diff/git-diff-symlink-reply'
import {
  GitBranchDiff,
  GitCommitDiff,
  GitDiff,
  GitFilePath,
  GitInlineHunkAction
} from '../../../../../../shared/rpc-contract/source-control/git-params'

import { GIT_BLAME_METHODS } from './git-blame-methods'

// Only WebSocket callers set clientKind; local/in-process diffs retain uncapped fidelity.
function remoteDiffContentBudget(
  clientKind: 'mobile' | 'runtime' | undefined,
  requestId: string | undefined
): number | undefined {
  return clientKind && requestId ? remoteRpcContentBudget(requestId) : undefined
}

export const GIT_DIFF_METHODS = [
  ...GIT_BLAME_METHODS,
  defineMethod({
    name: 'git.inlineSnapshot',
    permission: 'workspace',
    share: 'not-shared',
    params: GitFilePath,
    handler: async (params, { runtime, clientKind, requestId }) => {
      const result = await runtime.getRuntimeGitInlineSnapshot(params.worktree, params.filePath)
      if (
        clientKind &&
        requestId &&
        remoteRpcResultExceedsContentBudget(result, remoteRpcContentBudget(requestId), [
          'headContent',
          'indexContent',
          'diskContent'
        ])
      ) {
        throw new Error('This file is too large for inline Git review over a remote connection.')
      }
      return result
    }
  }),
  defineMethod({
    name: 'git.applyInlineHunk',
    permission: 'workspace',
    share: 'not-shared',
    params: GitInlineHunkAction,
    handler: async (params, { runtime }) =>
      runtime.applyRuntimeGitInlineHunk(params.worktree, params)
  }),
  defineMethod({
    name: 'git.diff',
    permission: 'workspace',
    share: 'not-shared',
    params: GitDiff,
    handler: async (params, { runtime, clientKind, requestId }) => {
      const diff = await runtime.getRuntimeGitDiff(
        params.worktree,
        params.filePath,
        params.staged,
        params.compareAgainstHead,
        remoteDiffContentBudget(clientKind, requestId),
        params.oldPath,
        params.encoding,
        params.wakeWslDistro === true
      )
      // Mobile diffs are never editable, so they need no wrapping.
      return clientKind === 'runtime' ? toRemoteGitDiffReply(diff) : diff
    }
  }),
  defineMethod({
    name: 'git.branchDiff',
    permission: 'workspace',
    share: 'not-shared',
    params: GitBranchDiff,
    handler: async (params, { runtime, clientKind, requestId }) =>
      runtime.getRuntimeGitBranchDiff(
        params.worktree,
        params.compare,
        params.filePath,
        params.oldPath,
        remoteDiffContentBudget(clientKind, requestId),
        params.encoding,
        params.wakeWslDistro === true
      )
  }),
  defineMethod({
    name: 'git.commitDiff',
    permission: 'workspace',
    share: 'not-shared',
    params: GitCommitDiff,
    handler: async (params, { runtime, clientKind, requestId }) =>
      runtime.getRuntimeGitCommitDiff(
        params.worktree,
        {
          commitOid: params.commitOid,
          parentOid: params.parentOid,
          filePath: params.filePath,
          oldPath: params.oldPath
        },
        remoteDiffContentBudget(clientKind, requestId),
        params.encoding,
        params.wakeWslDistro === true
      )
  })
]
