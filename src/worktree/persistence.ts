import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { WorkTreeServerKernel } from './server-kernel.ts'
import type {
  CreateWorkTreeInput,
  WorkTreeState,
  WorkTreeStoreOptions,
} from './types.ts'

const DEFAULT_FOLDER_NAME = '.pepapico-tree-root'
const STATE_FILE_NAME = 'tree-state.json'
const ROOT_NODE_FILE_NAME = 'root-node.json'
const META_FILE_NAME = 'root-meta.json'

interface RootMetaFile {
  version: string
  workTreeId: string
  projectId: string
  rootNodeId: string
  rootNodeName: string
  stateFile: string
  updatedAt: string
}

export class WorkTreeRootStore {
  readonly projectPath: string
  readonly folderName: string
  readonly rootDir: string
  readonly stateFilePath: string
  readonly rootNodeFilePath: string
  readonly metaFilePath: string

  constructor(projectPath: string, options: WorkTreeStoreOptions = {}) {
    this.projectPath = resolve(projectPath)
    this.folderName = options.folderName ?? DEFAULT_FOLDER_NAME
    this.rootDir = join(this.projectPath, this.folderName)
    this.stateFilePath = join(this.rootDir, STATE_FILE_NAME)
    this.rootNodeFilePath = join(this.rootDir, ROOT_NODE_FILE_NAME)
    this.metaFilePath = join(this.rootDir, META_FILE_NAME)
  }

  exists(): boolean {
    return existsSync(this.rootDir) && existsSync(this.stateFilePath)
  }

  create(kernelInput: CreateWorkTreeInput): WorkTreeServerKernel {
    if (this.exists()) {
      throw new Error(`tree root 已存在，不能重复初始化: ${this.rootDir}`)
    }
    const kernel = WorkTreeServerKernel.create(kernelInput)
    this.save(kernel.snapshot())
    return kernel
  }

  restoreKernel(): WorkTreeServerKernel {
    return WorkTreeServerKernel.restore(this.loadState())
  }

  restoreOrCreate(kernelInput: CreateWorkTreeInput): WorkTreeServerKernel {
    return this.exists() ? this.restoreKernel() : this.create(kernelInput)
  }

  attach(kernel: WorkTreeServerKernel): () => void {
    this.save(kernel.snapshot())
    return kernel.onEvent((_event, state) => {
      this.save(state)
    })
  }

  loadState(): WorkTreeState {
    if (!this.exists()) {
      throw new Error(`tree root 不存在，无法恢复: ${this.rootDir}`)
    }
    return JSON.parse(readFileSync(this.stateFilePath, 'utf-8')) as WorkTreeState
  }

  save(state: WorkTreeState): void {
    mkdirSync(this.rootDir, { recursive: true })
    writeFileSync(this.stateFilePath, JSON.stringify(state, null, 2), 'utf-8')
    writeFileSync(this.rootNodeFilePath, JSON.stringify(state.nodes[state.rootNodeId], null, 2), 'utf-8')
    writeFileSync(this.metaFilePath, JSON.stringify(this.createMeta(state), null, 2), 'utf-8')
  }

  destroy(): void {
    if (!existsSync(this.rootDir)) return
    rmSync(this.rootDir, { recursive: true, force: true })
  }

  private createMeta(state: WorkTreeState): RootMetaFile {
    const rootNode = state.nodes[state.rootNodeId]
    return {
      version: state.version,
      workTreeId: state.id,
      projectId: state.projectId,
      rootNodeId: state.rootNodeId,
      rootNodeName: rootNode?.name ?? state.rootNodeId,
      stateFile: STATE_FILE_NAME,
      updatedAt: state.updatedAt,
    }
  }
}

export function getDefaultWorkTreeRootFolderName(): string {
  return DEFAULT_FOLDER_NAME
}