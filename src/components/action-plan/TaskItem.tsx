import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text, TouchableRipple } from 'react-native-paper';
import type { ActionTask, ActionTaskStatus } from '../../types/database';
import type { StepState } from '../../lib/planSteps';
import { formatTaskDue } from '../../lib/taskDue';
import { DEADLINE_PILL_BG, deadlineStyles } from '../MatchPills';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

interface TaskItemProps {
  task: ActionTask;
  /** 0-based position: the node shows index + 1. */
  index: number;
  state: StepState;
  /** The last step draws the line only down to its node. */
  isLast: boolean;
  onSetStatus: (task: ActionTask, next: ActionTaskStatus) => void;
  /** "Segítség": the Copilot on this grant; without a match there is none. */
  onHelp?: (task: ActionTask) => void;
}

/** The node's x centre on the line; the screen's line and the 44 px target share it. */
export const STEP_NODE_SIZE = 44;

// Card 83c9d624: Android's default break strategy split long words mid-word ("Megfelelőség-viz|sgálat"); these two
// props keep the title breaking at spaces and hyphens (both Android-only, iOS already wraps at word boundaries).
const TITLE_BREAK = { textBreakStrategy: 'simple', android_hyphenationFrequency: 'none' } as const;

/** The step's due date (round 12-09, proposal 3) in the grant card's deadline colours; nothing without a date. */
function DuePill({ task, done }: { task: ActionTask; done: boolean }) {
  const due = formatTaskDue(task.due_date, done);
  if (!due) return null;
  return (
    <View style={[styles.duePill, { backgroundColor: DEADLINE_PILL_BG[due.tone] }]} testID={`task-due-${task.id}`}>
      <Icon source={due.tone === 'expired' ? 'calendar-remove' : 'calendar-clock'} size={14} color={String(StyleSheet.flatten(deadlineStyles[due.tone]).color)} />
      <Text variant="labelMedium" style={[styles.dueText, deadlineStyles[due.tone]]} testID={`task-due-text-${task.id}`}>
        {due.label}
      </Text>
    </View>
  );
}

/**
 * "B) Idővonal" (Péter 20098, PR 4): one step on the "Út a beadásig" line. The node on the line is the step's
 * checkbox (a done step is a green tick, the current one saffron, the rest a numbered ring). The current step opens
 * into a panel with its description and the screen's main action, "Kész", and "Segítség" beside it.
 */
export const TaskItem = memo(({ task, index, state, isLast, onSetStatus, onHelp }: TaskItemProps) => {
  const done = state === 'done';
  const toggle = () => onSetStatus(task, done ? 'todo' : 'done');
  return (
    <View style={styles.row} testID={`task-${task.id}`}>
      <View style={styles.rail}>
        {/* The line behind the node: from the top, down to the next step (the last step stops at its node). */}
        <View style={[styles.line, isLast && styles.lineLast, index === 0 && styles.lineFirst]} />
        <TouchableRipple
          onPress={toggle}
          borderless
          style={styles.nodeTarget}
          // role + aria-checked: React Native Web drops accessibilityState here (measured 12-05: no aria-checked).
          role="checkbox"
          aria-checked={done}
          accessibilityLabel={`${index + 1}. lépés: ${task.title}`}
          testID={`task-node-${task.id}`}
        >
          <View style={[styles.node, done ? styles.nodeDone : state === 'current' ? styles.nodeCurrent : styles.nodeTodo]}>
            {done ? (
              <Icon source="check" size={20} color={tokens.bg} />
            ) : (
              <Text style={[styles.nodeNumber, state === 'current' ? styles.nodeNumberCurrent : styles.nodeNumberTodo]}>{index + 1}</Text>
            )}
          </View>
        </TouchableRipple>
      </View>

      {state === 'current' ? (
        <View style={styles.currentPanel} testID={`task-current-${task.id}`}>
          <Text variant="labelMedium" style={styles.currentLabel}>MOST EZEN DOLGOZOL</Text>
          <Text {...TITLE_BREAK} style={[styles.title, styles.titleCurrent]} testID={`task-title-${task.id}`}>
            {task.title}
          </Text>
          <DuePill task={task} done={false} />
          {task.description ? (
            <Text variant="bodyMedium" style={styles.description} testID={`task-description-${task.id}`}>
              {task.description}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Button
              mode="contained"
              icon="check"
              onPress={() => onSetStatus(task, 'done')}
              contentStyle={styles.target48}
              labelStyle={styles.actionLabel}
              testID={`task-done-${task.id}`}
            >
              Kész
            </Button>
            {onHelp ? (
              <Button
                mode="outlined"
                icon="message-text-outline"
                onPress={() => onHelp(task)}
                contentStyle={styles.target48}
                labelStyle={styles.actionLabel}
                accessibilityLabel={`Segítség a Copilottól ehhez a lépéshez: ${task.title}`}
                testID={`task-help-${task.id}`}
              >
                Segítség
              </Button>
            ) : null}
          </View>
        </View>
      ) : (
        <View style={styles.plain}>
          <Text {...TITLE_BREAK} style={[styles.title, done && styles.titleDone]} testID={`task-title-${task.id}`}>
            {task.title}
          </Text>
          <DuePill task={task} done={done} />
        </View>
      )}
    </View>
  );
});
TaskItem.displayName = 'TaskItem';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  rail: {
    width: STEP_NODE_SIZE,
    alignItems: 'center',
  },
  line: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: tokens.lineStrong,
  },
  lineFirst: {
    top: STEP_NODE_SIZE / 2,
  },
  lineLast: {
    bottom: undefined,
    height: STEP_NODE_SIZE / 2,
  },
  nodeTarget: {
    width: STEP_NODE_SIZE,
    height: STEP_NODE_SIZE,
    borderRadius: STEP_NODE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  node: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeDone: {
    backgroundColor: tokens.good,
  },
  nodeCurrent: {
    backgroundColor: tokens.accent,
  },
  nodeTodo: {
    backgroundColor: tokens.bg,
    borderWidth: 2,
    borderColor: tokens.lineStrong,
  },
  nodeNumber: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    fontSize: 14,
  },
  nodeNumberCurrent: {
    color: tokens.onAccent,
  },
  nodeNumberTodo: {
    color: tokens.ink2,
  },
  plain: {
    flex: 1,
    justifyContent: 'center',
    minHeight: STEP_NODE_SIZE + 8,
    paddingVertical: 6,
  },
  title: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    fontSize: 16,
    lineHeight: 22,
    color: tokens.ink,
  },
  // Quieter, not struck through: the line's green tick says it is done.
  titleDone: {
    color: tokens.ink3,
  },
  titleCurrent: {
    fontSize: 17,
    lineHeight: 24,
  },
  duePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  dueText: {
    flexShrink: 1,
  },
  currentPanel: {
    flex: 1,
    backgroundColor: tokens.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.line,
    padding: 16,
    gap: 6,
    marginVertical: 6,
  },
  currentLabel: {
    color: tokens.accentInk,
    letterSpacing: 1,
  },
  description: {
    color: tokens.ink2,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  target48: {
    minHeight: 48,
  },
  actionLabel: {
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    fontSize: 16,
  },
});
