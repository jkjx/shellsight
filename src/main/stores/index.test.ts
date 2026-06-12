import { describe, expect, it } from 'vitest'
import type { Project } from '../../shared/types.js'
import { sortProjects } from './index.js'

function proj(id: string, lastActivity: number, name = id): Project {
  return {
    id,
    path: id,
    name,
    archived: false,
    sessions: { claude: 0, codex: 0, opencode: 0, shell: 0 },
    lastActivity,
  }
}

describe('sortProjects', () => {
  it('orders explicitly-ordered projects ascending before unordered ones', () => {
    const projects = [proj('a', 100), proj('b', 200), proj('c', 300)]
    const orders = new Map([
      ['b', 0],
      ['a', 1],
    ])
    const sorted = sortProjects(projects, orders).map((p) => p.id)
    // b (order 0), a (order 1), then c (unordered) last
    expect(sorted).toEqual(['b', 'a', 'c'])
  })

  it('sorts unordered projects alphabetically by name, NOT by recency', () => {
    // Most-recent activity is on "zebra"; it must still sort last.
    const projects = [
      proj('p1', 100, 'zebra'),
      proj('p2', 999, 'apple'),
      proj('p3', 500, 'mango'),
    ]
    const sorted = sortProjects(projects, new Map()).map((p) => p.name)
    expect(sorted).toEqual(['apple', 'mango', 'zebra'])
  })

  it('alphabetical sort is case-insensitive', () => {
    const projects = [proj('p1', 1, 'Beta'), proj('p2', 1, 'alpha'), proj('p3', 1, 'Gamma')]
    const sorted = sortProjects(projects, new Map()).map((p) => p.name)
    expect(sorted).toEqual(['alpha', 'Beta', 'Gamma'])
  })

  it('places all ordered projects ahead of all unordered ones', () => {
    const projects = [proj('unordered', 9999, 'aaa'), proj('ordered', 1, 'zzz')]
    const orders = new Map([['ordered', 5]])
    const sorted = sortProjects(projects, orders).map((p) => p.id)
    expect(sorted).toEqual(['ordered', 'unordered'])
  })

  it('breaks name ties by id deterministically', () => {
    const projects = [proj('/b/proj', 1, 'proj'), proj('/a/proj', 1, 'proj')]
    const sorted = sortProjects(projects, new Map()).map((p) => p.id)
    expect(sorted).toEqual(['/a/proj', '/b/proj'])
  })

  it('does not mutate the input array', () => {
    const projects = [proj('a', 1), proj('b', 2)]
    const copy = [...projects]
    sortProjects(projects, new Map())
    expect(projects).toEqual(copy)
  })
})
