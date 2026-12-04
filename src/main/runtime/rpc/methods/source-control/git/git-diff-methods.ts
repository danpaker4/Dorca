import { defineMethod } from '../../../core'
import {
  remoteRpcContentBudget,
  remoteRpcResultExceedsContentBudget
} from '../../../../../../shared/remote-runtime/rpc/remote-rpc-content-budget'
import {
  GitBranchDiff,
  GitCommitDiff,
  GitDiff,
  GitFilePath,
  GitInlineHunkAction
} from '../../../../../../shared/rpc-contract/source-control/git-params'

// Only WebSocket callers set clientKind; local/in-process diffs retain uncapped fidelity.
function remoteDiffContentBudget(
  clientKind: 'mobile' | 'runtime' | undefined,
  requestId: string | undefined
): number | undefined {
  return clientKind && requestId ? remoteRpcContentBudget(requestId) : undefined
}

export const GIT_DIFF_METHODS = [
  defineMethod({
    name: 'git.inlineSnapshot',
    permission: 'workspace',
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
    params: GitInlineHunkAction,
    handler: async (params, { runtime }) =>
      runtime.applyRuntimeGitInlineHunk(params.worktree, params)
  }),
  defineMethod({
    name: 'git.diff',
    permission: 'workspace',
    params: GitDiff,
    handler: async (params, { runtime, clientKind, requestId }) =>
      runtime.getRuntimeGitDiff(
        params.worktree,
        params.filePath,
        params.staged,
        params.compareAgainstHead,
        remoteDiffContentBudget(clientKind, requestId),
        params.oldPath,
        params.encoding
      )
  }),
  defineMethod({
    name: 'git.branchDiff',
    permission: 'workspace',
    params: GitBranchDiff,
    handler: async (params, { runtime, clientKind, requestId }) =>
      runtime.getRuntimeGitBranchDiff(
        params.worktree,
        params.compare,
        params.filePath,
        params.oldPath,
        remoteDiffContentBudget(clientKind, requestId),
        params.encoding
      )
  }),
  defineMethod({
    name: 'git.commitDiff',
    permission: 'workspace',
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
        params.encoding
      )
  })
]
