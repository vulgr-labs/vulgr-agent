import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseSkillMarkdown, getAgentCommands } from '../engine/agentCommands.js';

describe('AgentCommands Suite', () => {
  it('parses YAML frontmatter from skill markdown', () => {
    const markdown = `---
name: vast-ai
description: Rent GPUs, manage instances, or create templates using the Vast.ai CLI.
---
# Vast AI Skill
Details here.`;
    const res = parseSkillMarkdown(markdown, 'fallback');
    assert.strictEqual(res.name, 'vast-ai');
    assert.strictEqual(res.description, 'Rent GPUs, manage instances, or create templates using the Vast.ai CLI.');
  });

  it('falls back to directory name and first paragraph if no frontmatter', () => {
    const markdown = `# My Custom Tool
This tool helps with testing.`;
    const res = parseSkillMarkdown(markdown, 'my-tool');
    assert.strictEqual(res.name, 'my-tool');
    assert.strictEqual(res.description, 'This tool helps with testing.');
  });

  it('returns built-in commands for agy agent', () => {
    const cmds = getAgentCommands('agy');
    assert.ok(cmds.length > 0);
    const goalCmd = cmds.find((c) => c.name === 'goal');
    assert.ok(goalCmd, 'Should contain /goal command');
    assert.strictEqual(goalCmd.agent, 'agy');

    const planCmd = cmds.find((c) => c.name === 'plan');
    assert.ok(planCmd, 'Should contain /plan command');

    // Also verify vast-ai or skills discovered if present in system
    const vastCmd = cmds.find((c) => c.name === 'vast-ai');
    if (vastCmd) {
      assert.strictEqual(vastCmd.category, 'skill');
    }
  });

  it('returns built-in commands for claude agent', () => {
    const cmds = getAgentCommands('claude');
    assert.ok(cmds.length > 0);
    const compactCmd = cmds.find((c) => c.name === 'compact');
    assert.ok(compactCmd, 'Should contain /compact command');
    assert.strictEqual(compactCmd.agent, 'claude');

    const costCmd = cmds.find((c) => c.name === 'cost');
    assert.ok(costCmd, 'Should contain /cost command');
  });

  it('returns built-in commands for codex and cursor agents', () => {
    const codexCmds = getAgentCommands('codex');
    assert.ok(codexCmds.some((c) => c.name === 'review'));

    const cursorCmds = getAgentCommands('cursor');
    assert.ok(cursorCmds.some((c) => c.name === 'edit'));
  });
});
