import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';
import { ActionPlanCard } from '../ActionPlanCard';
import { supabase } from '../../../lib/supabase';
import { logger } from '../../../utils/logger';
import { generateAndSharePDF } from '../../../utils/documentGenerator';
import { ActionPlan, BusinessProfile } from '../../../types/database';
import { metasOutsideWhitelist, trackCalls } from '../../../test-utils/events';
import { tokens } from '../../../config/tokens';

// Mock dependencies
// The profile gate (card 431a496e) has its own test; here generation itself is under test.
jest.mock('../../../hooks/useProfileGate', () => ({ useProfileGate: () => ({ gate: (action: () => void) => action(), dialog: null }) }));

jest.mock('../../../lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: jest.fn(),
    },
  },
}));

jest.mock('../../../utils/logger', () => ({
  logger: {
    error: jest.fn(),
  },
}));

jest.mock('../../../utils/documentGenerator', () => ({
  generateAndSharePDF: jest.fn(),
}));

jest.mock('../TaskItem', () => {
  const React = require('react');
  return {
    TaskItem: (props: any) => React.createElement('TaskItem', props)
  };
});

jest.mock('react-native-paper', () => {
  const React = require('react');
  const createMockComponent = (name: string) => {
    const Component = (props: any) => React.createElement(name, props, props.children);
    Component.displayName = name;
    return Component;
  };

  const Card = createMockComponent('Card') as any;
  Card.Content = createMockComponent('Card.Content');
  Card.Actions = createMockComponent('Card.Actions');

  const List = {
    Section: createMockComponent('List.Section')
  };

  return {
    Text: createMockComponent('Text'),
    Card,
    Button: createMockComponent('Button'),
    List,
    ProgressBar: createMockComponent('ProgressBar'),
    Divider: createMockComponent('Divider'),
  };
});

// Provide explicit mocks for react-native components without requireActual due to React 19 testing constraints in pure Node
jest.mock('react-native', () => {
  const React = require('react');
  const View = (props: any) => React.createElement('View', props, props.children);
  return {
    View,
    Alert: {
      alert: jest.fn(),
    },
    // notify() reads the platform: these tests are the phone's path, where it stays Alert.alert
    Platform: { OS: 'ios' },
    StyleSheet: {
      create: jest.fn((styles) => styles),
    },
  };
});

describe('ActionPlanCard PDF Generation', () => {
  const mockPlan: ActionPlan = {
    id: 'plan-123',
    title: 'Test Plan',
    created_at: '2024-01-01T00:00:00Z',
    match_id: 'match-123',
    ai_context: {},
    business_profile_id: 'profile-123',
  };

  const mockProfile: BusinessProfile = {
    id: 'profile-123',
    user_id: 'user-123',
    company_name: 'Test Corp',
    tax_number: '12345678-1-12',
    registration_number: '01-09-123456',
    address: 'Test Address',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    contact_name: null,
    contact_email: null,
    contact_phone: null,
    industry: null,
    employee_count: null,
    annual_revenue: null,
    founded_year: null,
    website: null,
    description: null,
    setup_completed: true,
  };

  const defaultProps = {
    plan: mockPlan,
    planTasks: [],
    planStats: {
      'plan-123': { totalTasks: 1, completedTasks: 0, progress: 0, percentage: 0 },
    },
    handleStatusChange: jest.fn(),
    profile: mockProfile,
    pdfLoading: false,
    setPdfLoading: jest.fn(),
    showAdIfAvailable: jest.fn((callback) => callback()),
    refetch: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const getPdfButton = (root: renderer.ReactTestRenderer) => {
    const buttons = root.root.findAllByType('Button');
    return buttons.find(b => b.props.icon === 'file-pdf-box');
  };

  it('handles successful PDF generation', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({
      data: { html: '<div>Mock PDF</div>' },
      error: null,
    });

    (generateAndSharePDF as jest.Mock).mockResolvedValue(undefined);

    let root: renderer.ReactTestRenderer | undefined;

    await act(async () => {
      root = renderer.create(<ActionPlanCard {...defaultProps} />);
    });

    const pdfButton = getPdfButton(root!);

    await act(async () => {
      await pdfButton?.props.onPress();
    });

    expect(defaultProps.setPdfLoading).toHaveBeenCalledWith(true);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('generate-document', {
      body: { business_profile_id: mockProfile.id, match_id: mockPlan.match_id }
    });
    expect(generateAndSharePDF).toHaveBeenCalledWith('<div>Mock PDF</div>', 'Test_Plan_uzleti_terv.pdf');
    expect(defaultProps.refetch).toHaveBeenCalled();
    expect(defaultProps.setPdfLoading).toHaveBeenCalledWith(false);
    // Card [G2]
    expect(trackCalls('doc_generated')).toEqual([['doc_generated', { ok: true }]]);
    expect(metasOutsideWhitelist()).toEqual([]);
  });

  it('handles error returned directly from supabase.functions.invoke', async () => {
    const mockError = new Error('Supabase function failed');
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({
      data: null,
      error: mockError,
    });

    let root: renderer.ReactTestRenderer | undefined;

    await act(async () => {
      root = renderer.create(<ActionPlanCard {...defaultProps} />);
    });

    const pdfButton = getPdfButton(root!);

    await act(async () => {
      await pdfButton?.props.onPress();
    });

    expect(logger.error).toHaveBeenCalledWith('PDF generation error:', mockError);
    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Nem sikerült elkészíteni a PDF-et. Kérlek, próbáld újra később.');
    expect(defaultProps.setPdfLoading).toHaveBeenCalledWith(false);
    expect(generateAndSharePDF).not.toHaveBeenCalled();
  });

  it('shows the server Hungarian text for a Gemini error (cut-off answer, 502), not the generic one', async () => {
    const serverText = 'Az AI válasza félbeszakadt, ezért a dokumentum nem készült el. Próbáld újra.';
    const mockError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: { status: 502, json: async () => ({ code: 'gemini_truncated', error: serverText }) },
    });
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: mockError });

    let root: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      root = renderer.create(<ActionPlanCard {...defaultProps} />);
    });
    await act(async () => {
      await getPdfButton(root!)?.props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalledWith('Hiba', serverText);
    // Card [G2]: only a code, never the server's text.
    expect(trackCalls('doc_generated')).toEqual([['doc_generated', { ok: false, error_code: 'server' }]]);
    expect(generateAndSharePDF).not.toHaveBeenCalled();
  });

  it('a 500 without a Gemini code keeps the generic message', async () => {
    const mockError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: { status: 500, json: async () => ({ error: 'Nem sikerült legenerálni a dokumentumot.' }) },
    });
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: mockError });

    let root: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      root = renderer.create(<ActionPlanCard {...defaultProps} />);
    });
    await act(async () => {
      await getPdfButton(root!)?.props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Nem sikerült elkészíteni a PDF-et. Kérlek, próbáld újra később.');
  });

  it('handles error inside data returned from supabase.functions.invoke', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({
      data: { error: 'Internal generation error' },
      error: null,
    });

    let root: renderer.ReactTestRenderer | undefined;

    await act(async () => {
      root = renderer.create(<ActionPlanCard {...defaultProps} />);
    });

    const pdfButton = getPdfButton(root!);

    await act(async () => {
      await pdfButton?.props.onPress();
    });

    expect(logger.error).toHaveBeenCalledWith('PDF generation error:', expect.any(Error));
    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Nem sikerült elkészíteni a PDF-et. Kérlek, próbáld újra később.');
    expect(defaultProps.setPdfLoading).toHaveBeenCalledWith(false);
    expect(generateAndSharePDF).not.toHaveBeenCalled();
  });

  it('handles unexpected exceptions during generation', async () => {
    const mockException = new Error('Network error');
    (supabase.functions.invoke as jest.Mock).mockRejectedValue(mockException);

    let root: renderer.ReactTestRenderer | undefined;

    await act(async () => {
      root = renderer.create(<ActionPlanCard {...defaultProps} />);
    });

    const pdfButton = getPdfButton(root!);

    await act(async () => {
      await pdfButton?.props.onPress();
    });

    expect(logger.error).toHaveBeenCalledWith('PDF generation error:', mockException);
    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Nem sikerült elkészíteni a PDF-et. Kérlek, próbáld újra később.');
    expect(defaultProps.setPdfLoading).toHaveBeenCalledWith(false);
    // Card [G2]: a failure without an HTTP status is a network error.
    expect(trackCalls('doc_generated')).toEqual([['doc_generated', { ok: false, error_code: 'network' }]]);
  });

  // Card [G2]: the Pro gate is doc_generated ok:false pro_required.
  it('the Pro gate (403) records doc_generated with pro_required', async () => {
    const proError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: { status: 403, json: async () => ({ code: 'pro_required', error: 'A dokumentum-generálás a Pro csomag része.' }) },
    });
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: proError });
    const onProRequired = jest.fn();
    let root: renderer.ReactTestRenderer | undefined;
    await act(async () => { root = renderer.create(<ActionPlanCard {...defaultProps} onProRequired={onProRequired} />); });
    await act(async () => { await getPdfButton(root!)?.props.onPress(); });
    expect(onProRequired).toHaveBeenCalled();
    expect(trackCalls('doc_generated')).toEqual([['doc_generated', { ok: false, error_code: 'pro_required' }]]);
    expect(metasOutsideWhitelist()).toEqual([]);
  });

  it('shows alert if profile or match_id is missing', async () => {
    const propsWithoutMatchId = {
      ...defaultProps,
      plan: { ...mockPlan, match_id: undefined }
    };

    let root: renderer.ReactTestRenderer | undefined;

    await act(async () => {
      root = renderer.create(<ActionPlanCard {...propsWithoutMatchId} />);
    });

    const pdfButton = getPdfButton(root!);

    await act(async () => {
      await pdfButton?.props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Nem generálható dokumentum: hiányzó cégprofil vagy pályázati azonosító.');
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });
});

// Round 2 (Lumen P2-5, P2-7): the progress bar had no name; the empty-plan line was #9E9E9E, 2.67:1.
describe('ActionPlanCard round 2 accessibility', () => {
  const { contrastRatio } = require('../../../test-utils/contrast');
  const props = {
    plan: { id: 'plan-9', title: 'Terv', created_at: '2024-01-01T00:00:00Z', match_id: 'm', ai_context: {}, business_profile_id: 'p' },
    planTasks: [],
    planStats: { 'plan-9': { totalTasks: 4, completedTasks: 1, progress: 0.25, percentage: 25 } },
    handleStatusChange: jest.fn(),
    profile: { id: 'p' },
    pdfLoading: false,
    setPdfLoading: jest.fn(),
    showAdIfAvailable: jest.fn(),
    refetch: jest.fn(),
  } as any;

  it('the progress bar is named with what it shows', async () => {
    let root!: renderer.ReactTestRenderer;
    await act(async () => { root = renderer.create(<ActionPlanCard {...props} />); });
    const bar = root.root.find((n) => (n.type as unknown) === 'ProgressBar');
    expect(bar.props.accessibilityLabel).toBe('Felkészültség: 1 kész a 4 feladatból');
  });

  it('the empty-plan line is at least 4.5:1 on the card surface', async () => {
    let root!: renderer.ReactTestRenderer;
    await act(async () => { root = renderer.create(<ActionPlanCard {...props} />); });
    const node = root.root.find((n) => (n.type as unknown) === 'Text' && n.props.children === 'Nincsenek feladatok ehhez az akciótervhez.');
    const style = [node.props.style].flat(3).reduce((a: any, s: any) => ({ ...a, ...(s || {}) }), {});
    expect(contrastRatio(style.color, tokens.surface)).toBeGreaterThanOrEqual(4.5);
  });
});
