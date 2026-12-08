import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createDorcaMacManifest,
  DORCA_MAC_ARCHES,
  describeDorcaMacInstaller
} from './dorca-mac-assets.mjs'
import { parseStableVersion, planDorcaRelease } from './dorca-release-plan.mjs'

const REPO = 'danpaker4/Dorca'
const UPSTREAM = 'stablyai/orca'
const ENVIRONMENT = 'dorca-release-approval'
const METADATA = 'config/dorca-release.json'
const CANDIDATE_REF = 'refs/dorca/approval-candidate'
const ASSETS = [
  'dorca-windows-setup.exe',
  'dorca-windows-setup.exe.blockmap',
  'latest.yml',
  ...DORCA_MAC_ARCHES.map((arch) => `dorca-macos-${arch}.dmg`),
  'latest-mac.yml'
]
const NOTES = 'release-notes.md'
const run = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true
  }).trim()
const git = (...args) => run('git', args)
const gh = (...args) => run('gh', [...args, '--repo', REPO])
const api = (path, query) => run('gh', ['api', path, ...(query ? ['--jq', query] : [])])
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const writeJson = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2))

if (process.env.GITHUB_REPOSITORY !== REPO || !process.env.RUNNER_TEMP) {
  throw new Error(`Run the release workflow in ${REPO}`)
}

const source = join(process.env.RUNNER_TEMP, 'dorca-source')
const dist = join(process.env.RUNNER_TEMP, 'dorca-dist')
const candidateFile = join(source, 'candidate.json')
const bundle = join(source, 'candidate.bundle')

function requireApproval() {
  const environment = JSON.parse(api(`repos/${REPO}/environments/${ENVIRONMENT}`))
  if (
    !environment.protection_rules?.some(
      (rule) =>
        rule.type === 'required_reviewers' &&
        rule.reviewers.length === 1 &&
        rule.reviewers[0].type === 'User' &&
        rule.reviewers[0].reviewer.login === 'danpaker4'
    )
  ) {
    throw new Error(`Configure danpaker4 as the required reviewer for ${ENVIRONMENT}`)
  }
}

function requireCommit(commit) {
  if (!/^[a-f0-9]{40}$/.test(commit ?? '')) {
    throw new Error('Expected a full Git commit SHA')
  }
  return commit
}

function latestDorcaTag() {
  return api(`repos/${REPO}/releases/latest`, '.tag_name')
}

function prepareCandidate() {
  const base = requireCommit(process.env.GITHUB_SHA)
  const input = process.env.DORCA_SOURCE_SHA?.trim()
  const commit = requireCommit(input || git('rev-parse', 'HEAD'))
  if (input) {
    if (process.env.DORCA_RELEASE_VERSION || process.env.DORCA_UPSTREAM_TAG) {
      throw new Error('Provide the candidate SHA or the version and upstream tag inputs')
    }
    git('fetch', '--no-tags', 'origin', commit)
  }
  git('merge-base', '--is-ancestor', base, commit)
  git('diff', '--quiet', base, commit, '--', '.github/workflows')
  const release = JSON.parse(git('show', `${commit}:${METADATA}`))
  parseStableVersion(release.version)
  const previousTag = latestDorcaTag()
  if (!previousTag.startsWith('v')) {
    throw new Error('The latest Dorca release is missing a stable version tag')
  }
  parseStableVersion(previousTag.slice(1))
  git('fetch', '--no-tags', 'origin', `refs/tags/${previousTag}`)
  const previous = JSON.parse(git('show', `FETCH_HEAD^{commit}:${METADATA}`))
  if (`v${previous.version}` !== previousTag || previous.version === release.version) {
    throw new Error('The candidate must declare a new Dorca version')
  }
  planDorcaRelease(previous, release.upstreamTag, release.version)
  requireCommit(release.upstreamCommit)
  const upstreamTag = api(
    `repos/${UPSTREAM}/releases/tags/${release.upstreamTag}`,
    'if .draft or .prerelease then error("Not an official stable release") else .tag_name end'
  )
  if (upstreamTag !== release.upstreamTag) {
    throw new Error('The upstream release does not match the candidate')
  }
  git('fetch', '--no-tags', `https://github.com/${UPSTREAM}.git`, `refs/tags/${upstreamTag}`)
  if (git('rev-parse', 'FETCH_HEAD^{commit}') !== release.upstreamCommit) {
    throw new Error('The Orca release commit does not match the candidate')
  }

  mkdirSync(source, { recursive: true })
  git('update-ref', CANDIDATE_REF, commit)
  git('bundle', 'create', bundle, CANDIDATE_REF, `^${base}${base === commit ? '^' : ''}`)
  const notesPath = `${commit}:docs/releases/dorca-${release.version}.md`
  const notesExist =
    spawnSync('git', ['cat-file', '-e', notesPath], { windowsHide: true }).status === 0
  const highlights = notesExist ? git('show', notesPath) : ''
  const notes = [
    `Dorca ${release.version} integrates the stable [Orca ${upstreamTag}](https://github.com/${UPSTREAM}/releases/tag/${upstreamTag}) source at \`${release.upstreamCommit}\`.`,
    highlights,
    'Download **dorca-windows-setup.exe** for Windows x64. Existing Windows installations can update through **Download → Update & Restart**. The unsigned installer may show an unknown-publisher prompt.',
    '### macOS installers',
    '- Apple Silicon (M-series): **dorca-macos-arm64.dmg**\n- Intel: **dorca-macos-x64.dmg**',
    'Open the DMG, quit Dorca and copy Dorca into Applications, replacing the previous version. These builds have no Apple Developer ID signature or notarization. If macOS blocks opening Dorca, review the download and use Privacy & Security → Open Anyway where permitted.',
    'Mac update notifications open this release page. Installing each update is manual.'
  ]
    .filter(Boolean)
    .join('\n\n')
  writeJson(candidateFile, { base, commit, previousTag, release })
  writeFileSync(join(source, NOTES), `${notes}\n`)
  appendFileSync(process.env.GITHUB_OUTPUT, `commit=${commit}\nversion=${release.version}\n`)
}

async function digest(name) {
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of createReadStream(join(dist, name))) {
    hash.update(chunk)
    size += chunk.length
  }
  if (size === 0) {
    throw new Error(`Empty release file: ${name}`)
  }
  return { size, sha256: hash.digest('hex') }
}

async function assemble() {
  const { commit, release } = readJson(candidateFile)
  const evidence = DORCA_MAC_ARCHES.map((arch) => readJson(join(dist, `${arch}.json`)))
  const macAssets = await Promise.all(
    DORCA_MAC_ARCHES.map(async (arch) => {
      const name = `dorca-macos-${arch}.dmg`
      const desc = await describeDorcaMacInstaller(join(dist, name), release.version, arch)
      return { name, size: desc.size, digest: `sha256:${desc.sha256}` }
    })
  )
  writeFileSync(
    join(dist, 'latest-mac.yml'),
    createDorcaMacManifest(release.version, evidence, macAssets)
  )
  const notes = readFileSync(join(source, NOTES), 'utf8')
  writeFileSync(join(dist, NOTES), notes)
  const checksums = await Promise.all(
    [...ASSETS, NOTES].map(async (name) => [name, await digest(name)])
  )
  writeJson(join(dist, 'checksums.json'), Object.fromEntries(checksums))
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      `## Dorca v${release.version} is ready for approval`,
      `Candidate commit: \`${commit}\``,
      `[Download the verified installers](${process.env.GITHUB_SERVER_URL}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID}#artifacts)`,
      notes
    ].join('\n\n')
  )
}

function findRelease(tag) {
  const result = spawnSync(
    'gh',
    ['release', 'view', tag, '--repo', REPO, '--json', 'apiUrl,isDraft,targetCommitish'],
    {
      encoding: 'utf8',
      windowsHide: true
    }
  )
  if (result.error) {
    throw result.error
  }
  if (result.status === 0) {
    return JSON.parse(result.stdout)
  }
  if (/release not found|404/i.test(result.stderr)) {
    return null
  }
  throw new Error(result.stderr)
}

async function publish() {
  requireApproval()
  const { base, commit, previousTag, release } = readJson(candidateFile)
  requireCommit(base)
  requireCommit(commit)
  parseStableVersion(release.version)
  const tag = `v${release.version}`
  git('fetch', '--no-tags', bundle, CANDIDATE_REF)
  if (
    git('rev-parse', 'FETCH_HEAD') !== commit ||
    JSON.stringify(JSON.parse(git('show', `${commit}:${METADATA}`))) !== JSON.stringify(release)
  ) {
    throw new Error('The source commit does not match the approved candidate')
  }
  git('merge-base', '--is-ancestor', base, commit)
  git('diff', '--quiet', base, commit, '--', '.github/workflows')

  const approved = readJson(join(dist, 'checksums.json'))
  for (const name of [...ASSETS, NOTES]) {
    const file = await digest(name)
    if (file.sha256 !== approved[name]?.sha256 || file.size !== approved[name].size) {
      throw new Error(`The approved file changed: ${name}`)
    }
  }
  const draft = findRelease(tag)
  if (draft && (!draft.isDraft || draft.targetCommitish !== commit)) {
    throw new Error('That Dorca version already has a published or unrelated release')
  }
  const main = api(`repos/${REPO}/git/ref/heads/main`, '.object.sha')
  if (latestDorcaTag() !== previousTag || (main !== base && main !== commit)) {
    throw new Error('Dorca changed while this release waited for approval. Start a fresh run.')
  }

  git('push', 'origin', `${commit}:refs/heads/main`)
  const notes = join(dist, NOTES)
  if (draft) {
    gh('release', 'edit', tag, '--notes-file', notes)
  } else {
    gh(
      'release',
      'create',
      tag,
      '--target',
      commit,
      '--draft',
      '--title',
      `Dorca ${release.version}`,
      '--notes-file',
      notes
    )
  }
  gh('release', 'upload', tag, ...ASSETS.map((name) => join(dist, name)), '--clobber')
  const uploadedDraft = findRelease(tag)
  if (!uploadedDraft?.isDraft || uploadedDraft.targetCommitish !== commit) {
    throw new Error('The draft release changed before publishing')
  }
  const apiPath = new URL(uploadedDraft.apiUrl).pathname.slice(1)
  const assets = JSON.parse(api(`${apiPath}/assets?per_page=100`))
  if (
    assets.length !== ASSETS.length ||
    !ASSETS.every((name) =>
      assets.some(
        (asset) =>
          asset.name === name &&
          asset.size === approved[name].size &&
          asset.digest === `sha256:${approved[name].sha256}`
      )
    )
  ) {
    throw new Error('The draft release assets do not match the approved files')
  }
  gh('release', 'edit', tag, '--draft=false', '--latest')
  console.log(`Published https://github.com/${REPO}/releases/tag/${tag}`)
}

switch (process.argv[2]) {
  case 'check-approval':
    requireApproval()
    break
  case 'candidate':
    prepareCandidate()
    break
  case 'assemble':
    await assemble()
    break
  case 'publish':
    await publish()
    break
  default:
    throw new Error('Expected check-approval, candidate, assemble, or publish')
}
