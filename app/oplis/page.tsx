'use client';

import React, { useState, useEffect, useMemo } from 'react';
import type { OfficerProfile, RelationshipWarmth, PowerRoleType, OfficeType } from '@/lib/types/oplis';

interface AppUser {
  id: string;
  name: string;
  role: 'boss' | 'staff';
}

const WARMTH_COLORS: Record<RelationshipWarmth, string> = {
  'Strong Advocate': 'bg-emerald-100 text-emerald-800 border-emerald-300',
  'Warm': 'bg-amber-100 text-amber-800 border-amber-300',
  'Neutral': 'bg-slate-100 text-slate-800 border-slate-300',
  'Cold': 'bg-sky-100 text-sky-800 border-sky-300',
  'Blocked / Hostile': 'bg-rose-100 text-rose-800 border-rose-300'
};

const INDIAN_STATES_LIST = [
  'Andhra Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Other'
];

const initialFormData = {
  officer_id: '',
  parent_lead_id: 'LEAD-CANARA-01',
  lead_name: 'Bank Signage & Digital Display Project',
  state_name: 'Madhya Pradesh',
  bank_organisation: 'Central Bank of India',
  office_type: 'Circle Office (CO)' as OfficeType,
  circle_zone_branch: 'Bhopal Circle Office',
  officer_name: '',
  designation: 'General Manager (GM)',
  department_section: 'General Administration (GA Section)',
  contact_mobile: '',
  official_email: '',
  office_address_cabin: '',
  power_level: 5,
  power_role_type: 'Decision Maker' as PowerRoleType,
  relationship_warmth: 'Warm' as RelationshipWarmth,
  meeting_summary: '',
  next_action_item: '',
  target_action_date: '',
  assigned_internal_user: ''
};

export default function OPLISDashboard() {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [usersList, setUsersList] = useState<AppUser[]>([]);
  const [selectedLoginUserId, setSelectedLoginUserId] = useState('');
  const [enteredPin, setEnteredPin] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryProfileId, setRecoveryProfileId] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [requestingRecovery, setRequestingRecovery] = useState(false);
  const [resettingPin, setResettingPin] = useState(false);
  const [newRecoveryPin, setNewRecoveryPin] = useState('');
  const [confirmRecoveryPin, setConfirmRecoveryPin] = useState('');

  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<'staff' | 'boss'>('staff');
  const [bossFilterStaffId, setBossFilterStaffId] = useState('ALL');

  const [officers, setOfficers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'strategic' | 'bottlenecks'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedState, setSelectedState] = useState<string | null>(null);
  const [selectedBank, setSelectedBank] = useState<string | null>(null);
  const [selectedOffice, setSelectedOffice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState(initialFormData);
  const [isCustomState, setIsCustomState] = useState(false);
  const [customStateValue, setCustomStateValue] = useState('');

  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiRawText, setAiRawText] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/oplis/users');
      const data = await res.json();
      if (data.success && Array.isArray(data.users)) {
        setUsersList(data.users);
        if (!selectedLoginUserId && data.users.length > 0) {
          setSelectedLoginUserId(data.users[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load users:', err);
    }
  };

  useEffect(() => {
    fetchUsers();
    try {
      const recoveryParams = new URLSearchParams(window.location.hash.slice(1));
      const token = recoveryParams.get('oplisReset') ?? '';
      const profileId = recoveryParams.get('profile') ?? '';
      const hasRecoveryLink = /^[A-Za-z0-9_-]{43}$/.test(token) && Boolean(profileId) && profileId.length <= 100;
      if (hasRecoveryLink) {
        setRecoveryToken(token);
        setRecoveryProfileId(profileId);
        localStorage.removeItem('oplis_active_session');
      } else {
        const saved = localStorage.getItem('oplis_active_session');
        if (saved) setCurrentUser(JSON.parse(saved));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsAuthChecking(false);
    }
  }, []);

  const fetchOfficers = async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const url = `/api/oplis?viewFilter=${activeFilter}&userRole=${currentUser.role}&userId=${currentUser.id}&filterStaffId=${bossFilterStaffId}&t=${Date.now()}`;
      const res = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'Bypass-Tunnel-Reminder': 'true',
          'Accept': 'application/json'
        }
      });
      clearTimeout(timeoutId);

      if (!res.ok) throw new Error('Server status ' + res.status);
      const data = await res.json();
      setOfficers(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error fetching officers:', err);
      setOfficers((prev) => (prev.length ? prev : []));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser) {
      fetchOfficers();
    }
  }, [currentUser, activeFilter, bossFilterStaffId]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await fetch('/api/oplis/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          userId: selectedLoginUserId,
          pin: enteredPin
        })
      });
      const data = await res.json();
      if (data.success && data.user) {
        setCurrentUser(data.user);
        localStorage.setItem('oplis_active_session', JSON.stringify(data.user));
        setEnteredPin('');
      } else {
        setLoginError(data.error || 'Galat PIN!');
      }
    } catch {
      setLoginError('Server error, check connection.');
    }
  };

  const handleForgotPin = async () => {
    setRecoveryError('');
    setRecoveryMessage('');
    setRequestingRecovery(true);
    try {
      const res = await fetch('/api/oplis/forgot-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: selectedLoginUserId }),
        signal: AbortSignal.timeout(30_000)
      });
      const data = await res.json() as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || 'PIN reset email could not be sent.');
      setRecoveryMessage(data.message || 'If this profile can be recovered, a single-use reset link has been sent to the configured recovery inbox.');
    } catch (err) {
      setRecoveryError(err instanceof DOMException && err.name === 'TimeoutError'
        ? 'PIN recovery timed out. Check your connection and try again.'
        : err instanceof Error ? err.message : 'PIN reset email could not be sent.');
    } finally {
      setRequestingRecovery(false);
    }
  };

  const handleResetPin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setRecoveryError('');
    setRecoveryMessage('');
    if (!/^\d{4}$/.test(newRecoveryPin)) {
      setRecoveryError('Enter a new 4-digit PIN.');
      return;
    }
    if (newRecoveryPin !== confirmRecoveryPin) {
      setRecoveryError('The PIN entries do not match.');
      return;
    }
    setResettingPin(true);
    try {
      const res = await fetch('/api/oplis/reset-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: recoveryProfileId,
          token: recoveryToken,
          pin: newRecoveryPin
        }),
        signal: AbortSignal.timeout(15_000)
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error || 'OPLIS PIN could not be reset.');
      setRecoveryMessage('OPLIS PIN reset successfully. Sign in with your new PIN.');
      setSelectedLoginUserId(recoveryProfileId);
      setRecoveryToken('');
      setRecoveryProfileId('');
      setNewRecoveryPin('');
      setConfirmRecoveryPin('');
      setEnteredPin('');
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } catch (err) {
      setRecoveryError(err instanceof DOMException && err.name === 'TimeoutError'
        ? 'PIN reset timed out. Check your connection and try again.'
        : err instanceof Error ? err.message : 'OPLIS PIN could not be reset.');
    } finally {
      setResettingPin(false);
    }
  };

  const handleLogout = () => {
    try {
      window.localStorage.removeItem('oplis_active_session');
    } catch (storageError) {
      console.error('Could not clear the saved OPLIS session:', storageError);
    }
    setCurrentUser(null);
    setEnteredPin('');
    setSelectedState(null);
    setSelectedBank(null);
    setSelectedOffice(null);
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim() || newStaffPin.trim().length !== 4) {
      alert('Name aur strictly 4 digit PIN enter karein.');
      return;
    }
    try {
      const res = await fetch('/api/oplis/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_user',
          name: newStaffName.trim(),
          pin: newStaffPin.trim(),
          role: newStaffRole
        })
      });
      const data = await res.json();
      if (data.success) {
        alert(`${newStaffName} successfully add ho gaya!`);
        setNewStaffName('');
        setNewStaffPin('');
        await fetchUsers();
      } else {
        alert(data.error || 'User add nahi ho paya.');
      }
    } catch {
      alert('Server error.');
    }
  };

  const handleDeleteStaff = async (userId: string, name: string) => {
    if (!confirm(`${name} ko delete karna chahte hain?`)) return;
    try {
      const res = await fetch(`/api/oplis/users?id=${userId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        await fetchUsers();
      } else {
        alert(data.error || 'Delete nahi ho paya.');
      }
    } catch {
      alert('Server error.');
    }
  };

  const stateGroups = useMemo(() => {
    const map: Record<string, number> = {};
    officers.forEach((o) => {
      const raw = (o.state_name || 'Other').trim();
      const formatted = raw
        .split(' ')
        .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');

      map[formatted] = (map[formatted] || 0) + 1;
    });
    return Object.entries(map).map(([state, count]) => ({ state, count }));
  }, [officers]);

  const bankGroups = useMemo(() => {
    if (!selectedState) return [];
    const map: Record<string, number> = {};
    officers
      .filter((o) => (o.state_name || '').trim().toLowerCase() === selectedState.trim().toLowerCase())
      .forEach((o) => {
        const bank = (o.bank_organisation || 'Other Bank').trim();
        map[bank] = (map[bank] || 0) + 1;
      });
    return Object.entries(map).map(([bank, count]) => ({ bank, count }));
  }, [officers, selectedState]);

  const officeGroups = useMemo(() => {
    if (!selectedState || !selectedBank) return [];
    const map: Record<string, { count: number; type: string }> = {};
    officers
      .filter(
        (o) =>
          (o.state_name || '').trim().toLowerCase() === selectedState.trim().toLowerCase() &&
          (o.bank_organisation || '').trim().toLowerCase() === selectedBank.trim().toLowerCase()
      )
      .forEach((o) => {
        const office = (o.circle_zone_branch || 'Main Office').trim();
        const type = o.office_type || 'Circle Office (CO)';
        if (!map[office]) {
          map[office] = { count: 1, type };
        } else {
          map[office].count += 1;
        }
      });
    return Object.entries(map).map(([office, meta]) => ({
      office,
      count: meta.count,
      type: meta.type
    }));
  }, [officers, selectedState, selectedBank]);

  const handleOpenAdd = () => {
    setIsEditing(false);
    const defaultSt = selectedState || 'Madhya Pradesh';
    const isOther = !INDIAN_STATES_LIST.includes(defaultSt) || defaultSt === 'Other';
    setIsCustomState(isOther);
    setCustomStateValue(isOther ? defaultSt : '');
    setFormData({
      ...initialFormData,
      state_name: defaultSt,
      bank_organisation: selectedBank || 'Central Bank of India',
      circle_zone_branch: selectedOffice || 'Branch Mandideep',
      assigned_internal_user: currentUser?.name || 'Staff'
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (officer: any) => {
    setIsEditing(true);
    const stName = officer.state_name || 'Madhya Pradesh';
    const isOther = !INDIAN_STATES_LIST.includes(stName) || stName === 'Other';
    setIsCustomState(isOther);
    setCustomStateValue(isOther ? stName : '');
    setFormData({
      officer_id: officer.officer_id || '',
      parent_lead_id: officer.parent_lead_id || 'LEAD-CANARA-01',
      lead_name: officer.lead_name || 'Bank Signage Project',
      state_name: isOther ? 'Other' : stName,
      bank_organisation: officer.bank_organisation || 'Central Bank of India',
      office_type: officer.office_type || 'Circle Office (CO)',
      circle_zone_branch: officer.circle_zone_branch || 'Branch Mandideep',
      officer_name: officer.officer_name || '',
      designation: officer.designation || 'Chief Manager',
      department_section: officer.department_section || 'General Administration (GA Section)',
      contact_mobile: officer.contact_mobile || '',
      official_email: officer.official_email || '',
      office_address_cabin: officer.office_address_cabin || '',
      power_level: Number(officer.power_level) || 3,
      power_role_type: officer.power_role_type || 'Influencer',
      relationship_warmth: officer.relationship_warmth || 'Warm',
      meeting_summary: officer.meeting_summary || '',
      next_action_item: officer.next_action_item || '',
      target_action_date: officer.target_action_date || '',
      assigned_internal_user: officer.assigned_internal_user || currentUser?.name || 'Staff'
    });
    setModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Is officer log ko delete karna chahte hain?')) return;
    await fetch(`/api/oplis?id=${id}`, {
      method: 'DELETE',
      headers: { 'Bypass-Tunnel-Reminder': 'true' }
    });
    fetchOfficers();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const finalStateName = isCustomState && customStateValue.trim()
        ? customStateValue.trim()
        : formData.state_name;

      const payload = {
        ...formData,
        state_name: finalStateName,
        created_by_user_id: currentUser?.id,
        created_by_name: currentUser?.name
      };

      const method = isEditing ? 'PUT' : 'POST';
      const res = await fetch('/api/oplis', {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Bypass-Tunnel-Reminder': 'true'
        },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        setModalOpen(false);
        await fetchOfficers();
      } else {
        alert('Data save nahi ho paya.');
      }
    } catch (err) {
      console.error(err);
      alert('Network request fail ho gayi.');
    }
  };

  const handleCardFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAiLoading(true);

    try {
      const imageBitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const maxDim = 1200;
      let width = imageBitmap.width;
      let height = imageBitmap.height;

      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context failed');
      ctx.drawImage(imageBitmap, 0, 0, width, height);

      const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
      const base64Data = compressedDataUrl.split(',')[1];

      const res = await fetch('/api/oplis/ai-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType: 'image/jpeg'
        })
      });

      const data = await res.json();

      if (data.success && data.extracted) {
        const extractedSt = data.extracted.state_name || 'Madhya Pradesh';
        const isOther = !INDIAN_STATES_LIST.includes(extractedSt) || extractedSt === 'Other';
        setIsCustomState(isOther);
        setCustomStateValue(isOther ? extractedSt : '');

        setFormData({
          ...initialFormData,
          ...data.extracted,
          assigned_internal_user: currentUser?.name || 'Staff'
        });
        setAiModalOpen(false);
        setIsEditing(false);
        setModalOpen(true);
      } else {
        alert('Card Scan Error: ' + (data.error || 'Server error.'));
      }
    } catch (err: any) {
      console.error('Frontend Card Parse Error:', err);
      alert('Card read error: ' + (err.message || 'Check connection'));
    } finally {
      setAiLoading(false);
      e.target.value = '';
    }
  };

  const startAiVoiceInput = () => {
    if (typeof window === 'undefined') return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice input Google Chrome browser support karta hai.');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'hi-IN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onstart = () => setIsRecording(true);
      rec.onend = () => setIsRecording(false);
      rec.onerror = () => setIsRecording(false);
      rec.onresult = (e: any) => {
        const text = e.results[0][0].transcript;
        setAiRawText((prev) => (prev ? `${prev} ${text}` : text));
      };
      rec.start();
    } catch {
      setIsRecording(false);
    }
  };

  const handleProcessVoiceAi = async () => {
    if (!aiRawText.trim()) {
      alert('Kripya pehle kuch bole.');
      return;
    }
    setAiLoading(true);
    try {
      const res = await fetch('/api/oplis/ai-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: aiRawText })
      });
      const data = await res.json();
      if (data.success && data.extracted) {
        const extractedSt = data.extracted.state_name || 'Madhya Pradesh';
        const isOther = !INDIAN_STATES_LIST.includes(extractedSt) || extractedSt === 'Other';
        setIsCustomState(isOther);
        setCustomStateValue(isOther ? extractedSt : '');

        setFormData({
          ...initialFormData,
          ...data.extracted,
          assigned_internal_user: currentUser?.name || 'Staff'
        });
        setAiModalOpen(false);
        setIsEditing(false);
        setModalOpen(true);
      } else {
        alert('AI voice data parse nahi kar paya: ' + (data.error || ''));
      }
    } catch {
      alert('AI server error.');
    } finally {
      setAiLoading(false);
    }
  };

  const todayStr = new Date().toISOString().split('T')[0];

  const visibleOfficers = useMemo(() => {
    if (searchTerm.trim()) {
      return officers.filter(
        (o) =>
          (o.officer_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
          (o.circle_zone_branch || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
          (o.bank_organisation || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
          (o.state_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
          (o.created_by_name || '').toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    if (!selectedState || !selectedBank || !selectedOffice) return [];

    return officers.filter(
      (o) =>
        (o.state_name || '').trim().toLowerCase() === selectedState.trim().toLowerCase() &&
        (o.bank_organisation || '').trim().toLowerCase() === selectedBank.trim().toLowerCase() &&
        (o.circle_zone_branch || '').trim().toLowerCase() === selectedOffice.trim().toLowerCase()
    );
  }, [officers, searchTerm, selectedState, selectedBank, selectedOffice]);

  const renderCard = (officer: any) => {
    const isOverdue = officer.target_action_date && officer.target_action_date < todayStr;
    const isDueToday = officer.target_action_date === todayStr;
    const creatorName = officer.created_by_name || officer.assigned_internal_user || 'Admin';

    return (
      <div
        key={officer.officer_id}
        className={`border rounded-xl p-5 bg-white shadow-sm hover:shadow-md transition flex flex-col justify-between relative ${
          isOverdue ? 'border-rose-400 ring-1 ring-rose-300' : ''
        }`}
      >
        <div>
          {/* Creator Information Banner */}
          <div className="mb-3 pb-2.5 border-b flex items-center justify-between">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-bold">
              <span>👤 Entry By:</span>
              <span className="font-extrabold text-indigo-700 uppercase tracking-wide">
                {creatorName}
              </span>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
              {officer.officer_id}
            </span>
          </div>

          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {isOverdue && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500 text-white">
                    OVERDUE
                  </span>
                )}
                {isDueToday && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-white animate-pulse">
                    DUE TODAY
                  </span>
                )}
              </div>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5 capitalize">{officer.officer_name}</h3>
              <p className="text-xs font-semibold text-slate-600">{officer.designation}</p>
            </div>

            <div className="text-right flex flex-col items-end">
              <span
                className={`text-[11px] px-2.5 py-1 rounded-full font-bold border ${
                  WARMTH_COLORS[officer.relationship_warmth as RelationshipWarmth] || 'bg-slate-100'
                }`}
              >
                {officer.relationship_warmth}
              </span>
              <p className="text-xs font-bold text-slate-500 mt-1">
                {Number(officer.power_level) === 6 ? 'Level 6 (Other)' : `Level ${officer.power_level}/5`}
              </p>
            </div>
          </div>

          <div className="mt-3 text-xs text-slate-600 space-y-1 bg-slate-50 p-2.5 rounded-lg border">
            <p>
              <strong>State:</strong> <span className="font-semibold text-slate-800">{officer.state_name}</span>
            </p>
            <p>
              <strong>Bank:</strong> {officer.bank_organisation}
            </p>
            <p>
              <strong>Office:</strong> {officer.circle_zone_branch} ({officer.office_type || 'CO'})
            </p>
            <p>
              <strong>Dept:</strong> {officer.department_section}
            </p>
            {officer.official_email && (
              <p>
                <strong>Email:</strong> {officer.official_email}
              </p>
            )}

            <div className="pt-1 flex items-center gap-2">
              <strong>Contact:</strong>
              <span className="font-mono text-slate-800">{officer.contact_mobile || 'Not set'}</span>
              {officer.contact_mobile && (
                <div className="flex items-center gap-1 ml-auto">
                  <a
                    href={`tel:${officer.contact_mobile}`}
                    className="px-2 py-0.5 bg-blue-100 hover:bg-blue-200 text-blue-700 rounded text-[11px] font-bold"
                  >
                    📞 Call
                  </a>
                  <a
                    href={`https://wa.me/${officer.contact_mobile.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-0.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded text-[11px] font-bold"
                  >
                    💬 WA
                  </a>
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 bg-amber-50/60 border border-amber-200/60 rounded-lg p-2.5 text-xs text-slate-800">
            <p className="font-semibold text-slate-900 mb-0.5">Intelligence Note:</p>
            <p className="italic">"{officer.meeting_summary || 'No discussion note.'}"</p>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t text-xs space-y-2">
          <div>
            <p className="font-semibold text-slate-900">Next Action Item:</p>
            <p className="text-indigo-600 font-semibold">{officer.next_action_item}</p>
            <div className="flex items-center justify-between text-slate-500 mt-1">
              <span>
                Target:{' '}
                <strong className={isOverdue ? 'text-rose-600' : 'text-slate-800'}>
                  {officer.target_action_date || 'N/A'}
                </strong>
              </span>
              <span>
                Assigned: <strong>{officer.assigned_internal_user || creatorName}</strong>
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-dashed">
            <button
              onClick={() => handleOpenEdit(officer)}
              className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded transition"
            >
              ✏️ Edit
            </button>
            <button
              onClick={() => handleDelete(officer.officer_id)}
              className="px-2.5 py-1 text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 font-semibold rounded transition"
            >
              🗑️ Delete
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (isAuthChecking) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl p-8 space-y-6">
          <div className="text-center space-y-1">
            <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center text-3xl mx-auto shadow-inner">
              🔐
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{recoveryToken ? 'Reset OPLIS PIN' : 'OPLIS Team Access'}</h1>
            <p className="text-xs text-slate-500">
              {recoveryToken ? `Set a new PIN for ${usersList.find((user) => user.id === recoveryProfileId)?.name || 'the selected profile'}.` : 'Apna profile chuniye aur 4-digit PIN enter karein'}
            </p>
          </div>

          {recoveryToken ? (
            <form onSubmit={handleResetPin} className="space-y-4">
              {recoveryError && <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">{recoveryError}</div>}
              <div>
                <label htmlFor="oplis-new-pin" className="text-xs font-bold text-slate-700 uppercase tracking-wider">New 4-Digit PIN</label>
                <input
                  id="oplis-new-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  required
                  autoFocus
                  className="w-full mt-1 border rounded-xl p-3 text-center text-2xl tracking-widest font-mono font-bold bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500"
                  value={newRecoveryPin}
                  onChange={(e) => setNewRecoveryPin(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="oplis-confirm-pin" className="text-xs font-bold text-slate-700 uppercase tracking-wider">Confirm New PIN</label>
                <input
                  id="oplis-confirm-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  required
                  className="w-full mt-1 border rounded-xl p-3 text-center text-2xl tracking-widest font-mono font-bold bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500"
                  value={confirmRecoveryPin}
                  onChange={(e) => setConfirmRecoveryPin(e.target.value)}
                />
              </div>
              <p className="text-xs text-slate-500">The single-use reset link expires 30 minutes after it was requested.</p>
              <button type="submit" disabled={resettingPin} className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-lg transition text-sm disabled:opacity-50">
                {resettingPin ? 'Resetting PIN…' : 'Reset OPLIS PIN'}
              </button>
            </form>
          ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label htmlFor="oplis-profile" className="text-xs font-bold text-slate-700 uppercase tracking-wider">Select Profile</label>
              <select
                id="oplis-profile"
                className="w-full mt-1 border rounded-xl p-3 text-sm bg-white font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                value={selectedLoginUserId}
                onChange={(e) => {
                  setSelectedLoginUserId(e.target.value);
                  setRecoveryMessage('');
                  setRecoveryError('');
                }}
              >
                {usersList.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} {u.role === 'boss' ? '(Admin / Super Admin)' : '(Field Staff)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">4-Digit Secret PIN</label>
              <input
                type="password"
                maxLength={4}
                required
                autoFocus
                placeholder="••••"
                className="w-full mt-1 border rounded-xl p-3 text-center text-2xl tracking-widest font-mono font-bold bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500"
                value={enteredPin}
                onChange={(e) => setEnteredPin(e.target.value)}
              />
           
            </div>

            {loginError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-lg transition text-sm"
            >
              Unlock OPLIS Dashboard ➔
            </button>
            <button
              type="button"
              disabled={requestingRecovery || !selectedLoginUserId}
              onClick={() => void handleForgotPin()}
              className="w-full -mt-2 text-sm font-semibold text-indigo-700 underline underline-offset-2 disabled:text-slate-400"
            >
              {requestingRecovery ? 'Requesting reset link…' : 'Forgot PIN?'}
            </button>
            {recoveryMessage && <div role="status" className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold text-center">{recoveryMessage}</div>}
            {recoveryError && <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">{recoveryError}</div>}
          </form>
          )}
          {recoveryMessage && recoveryToken && <div role="status" className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold text-center">{recoveryMessage}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Client Filtering &amp; Liaisoning Intelligence
            </h1>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                currentUser.role === 'boss'
                  ? 'bg-purple-100 text-purple-800 border border-purple-200'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}
            >
              {currentUser.role === 'boss' ? '👑 Admin' : '👤 Field Staff'}
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Active User: <strong className="text-slate-800">{currentUser.name}</strong> •{' '}
            {currentUser.role === 'boss' ? 'Full All-India Visibility' : 'Restricted Personal Feed'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {currentUser.role === 'boss' && (
            <button
              onClick={() => setTeamModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition"
            >
              <span>👥 Manage Team</span>
            </button>
          )}

          <button
            onClick={() => {
              setAiRawText('');
              setAiModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-semibold rounded-lg shadow transition text-xs"
          >
            <span>⚡ AI Smart Entry</span>
          </button>

          <button
            onClick={handleOpenAdd}
            className="inline-flex items-center px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg shadow transition text-xs"
          >
            + Manual Log
          </button>

          <button
            onClick={handleLogout}
            title="Switch User / Logout"
            className="px-3 py-2 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold transition"
          >
            🚪 Logout
          </button>
        </div>
      </div>

      {/* Filter Tabs & Staff Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50 p-3 rounded-lg border">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md border ${
              activeFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Stakeholders ({loading ? '...' : officers.length})
          </button>
          <button
            onClick={() => setActiveFilter('strategic')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md border ${
              activeFilter === 'strategic'
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-emerald-800 hover:bg-emerald-50 border-emerald-300'
            }`}
          >
            🟢 Strategic (L4/L5 Advocates)
          </button>
          <button
            onClick={() => setActiveFilter('bottlenecks')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md border ${
              activeFilter === 'bottlenecks'
                ? 'bg-rose-700 text-white border-rose-700'
                : 'bg-white text-rose-800 hover:bg-rose-50 border-rose-300'
            }`}
          >
            🔴 File Bottlenecks (L4 Cold)
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {currentUser.role === 'boss' && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <span>Filter By Staff:</span>
              <select
                value={bossFilterStaffId}
                onChange={(e) => setBossFilterStaffId(e.target.value)}
                className="border bg-white rounded-md px-2.5 py-1.5 text-xs shadow-sm font-bold text-indigo-700"
              >
                <option value="ALL">All Executives (Combined)</option>
                {usersList.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} {u.role === 'boss' ? '(Admin)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <input
            type="text"
            placeholder="Search Officer, Bank, Staff..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="border bg-white rounded-md px-3 py-1.5 text-xs w-64 shadow-sm"
          />
        </div>
      </div>

      {/* Breadcrumb Navigation */}
      {!searchTerm && (
        <div className="flex items-center gap-2 text-sm font-semibold bg-white px-4 py-2.5 rounded-lg border shadow-sm">
          <button
            onClick={() => {
              setSelectedState(null);
              setSelectedBank(null);
              setSelectedOffice(null);
            }}
            className={`${
              !selectedState ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'
            } flex items-center gap-1`}
          >
            <span>🇮🇳 All States</span>
          </button>

          {selectedState && (
            <>
              <span className="text-slate-400">/</span>
              <button
                onClick={() => {
                  setSelectedBank(null);
                  setSelectedOffice(null);
                }}
                className={`${
                  !selectedBank ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'
                }`}
              >
                📍 {selectedState}
              </button>
            </>
          )}

          {selectedBank && (
            <>
              <span className="text-slate-400">/</span>
              <button
                onClick={() => setSelectedOffice(null)}
                className={`${
                  !selectedOffice ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'
                }`}
              >
                🏦 {selectedBank}
              </button>
            </>
          )}

          {selectedOffice && (
            <>
              <span className="text-slate-400">/</span>
              <span className="text-indigo-600">🏛️ {selectedOffice}</span>
            </>
          )}
        </div>
      )}

      {/* Main Content Area */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16 space-y-2">
          <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-medium text-slate-400">Loading intelligence data...</p>
        </div>
      ) : searchTerm ? (
        <div className="space-y-4">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Search Results for "{searchTerm}" ({visibleOfficers.length})
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleOfficers.map((officer) => renderCard(officer))}
          </div>
        </div>
      ) : !selectedState ? (
        /* Level 1: States Folder View */
        <div className="space-y-4">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Select State Vertical ({stateGroups.length})
          </p>
          {stateGroups.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-xl border border-dashed text-slate-400 text-sm">
              Koi data uplabdh nahi hai. "+ Manual Log" ya "⚡ AI Smart Entry" se visiting card add karein.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {stateGroups.map((group) => {
                const stateCreators = Array.from(
                  new Set(
                    officers
                      .filter((o) => (o.state_name || '').trim().toLowerCase() === group.state.toLowerCase())
                      .map((o) => o.created_by_name || 'Admin')
                  )
                );

                return (
                  <div
                    key={group.state}
                    onClick={() => setSelectedState(group.state)}
                    className="cursor-pointer bg-white border rounded-xl p-5 shadow-sm hover:shadow-md hover:border-indigo-400 transition flex items-center justify-between group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center text-xl group-hover:scale-110 transition">
                        📁
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 group-hover:text-indigo-600 transition">
                          {group.state}
                        </h3>
                        <p className="text-xs text-slate-500 font-medium">{group.count} Active Officers</p>
                        {currentUser.role === 'boss' && (
                          <p className="text-[10px] text-indigo-600 font-bold mt-0.5">
                            By: {stateCreators.join(', ')}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="text-slate-400 group-hover:text-indigo-600 font-bold">➔</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : !selectedBank ? (
        /* Level 2: Banks Folder View */
        <div className="space-y-4">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Select Bank under {selectedState} ({bankGroups.length})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {bankGroups.map((group) => (
              <div
                key={group.bank}
                onClick={() => setSelectedBank(group.bank)}
                className="cursor-pointer bg-white border rounded-xl p-5 shadow-sm hover:shadow-md hover:border-indigo-400 transition flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center text-xl group-hover:scale-110 transition">
                    🏦
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 group-hover:text-indigo-600 transition">
                      {group.bank}
                    </h3>
                    <p className="text-xs text-slate-500">{group.count} Officers Mapped</p>
                  </div>
                </div>
                <span className="text-slate-400 group-hover:text-indigo-600 font-bold">➔</span>
              </div>
            ))}
          </div>
        </div>
      ) : !selectedOffice ? (
        /* Level 3: Circle / Zonal / Regional Offices View */
        <div className="space-y-4">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Select Office for {selectedBank} ({officeGroups.length})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {officeGroups.map((group) => (
              <div
                key={group.office}
                onClick={() => setSelectedOffice(group.office)}
                className="cursor-pointer bg-white border rounded-xl p-5 shadow-sm hover:shadow-md hover:border-indigo-400 transition flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl group-hover:scale-110 transition">
                    🏛️
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-indigo-600 tracking-wider">
                      {group.type}
                    </span>
                    <h3 className="font-bold text-slate-900 group-hover:text-indigo-600 transition">
                      {group.office}
                    </h3>
                    <p className="text-xs text-slate-500">{group.count} Officers Active</p>
                  </div>
                </div>
                <span className="text-slate-400 group-hover:text-indigo-600 font-bold">➔</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Level 4: Final Officers Intelligence Grid */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Officers stationed at {selectedOffice} ({visibleOfficers.length})
            </p>
          </div>
          {visibleOfficers.length === 0 ? (
            <p className="text-slate-500 text-sm py-12 text-center border border-dashed rounded-xl bg-white">
              Is office me koi officer mapped nahi hai. Upar "+ Manual Log" dabakar add karein.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleOfficers.map((officer) => renderCard(officer))}
            </div>
          )}
        </div>
      )}

      {/* AI Smart Entry Modal */}
      {aiModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-5 border">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <span className="text-2xl">⚡</span>
                <h2 className="text-lg font-bold text-slate-900">AI Liaisoning Smart Ingest</h2>
              </div>
              <button onClick={() => setAiModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>

            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 text-center space-y-2">
                <p className="text-xs font-bold text-indigo-950 uppercase tracking-wider">📷 Option 1: Visiting Card Scan</p>
                <p className="text-xs text-slate-500">Mobile camera ya gallery se photo upload karein</p>
                
                <label className="inline-block cursor-pointer px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-sm transition">
                  {aiLoading ? 'Gemini Reading Card...' : '📁 Choose Card Photo / Camera'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={handleCardFileSelect}
                    disabled={aiLoading}
                  />
                </label>
              </div>

              <div className="p-4 rounded-xl border bg-slate-50 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-800 uppercase tracking-wider">🎙️ Option 2: Speak Voice Note</p>
                  <button
                    type="button"
                    onClick={startAiVoiceInput}
                    className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
                      isRecording ? 'bg-rose-500 text-white animate-pulse' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    <span>🎙️</span>
                    <span>{isRecording ? 'Listening...' : 'Tap to Speak'}</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={aiRawText}
                  onChange={(e) => setAiRawText(e.target.value)}
                  placeholder="e.g. 'Central Bank Mandideep me Chief Manager Anand Chandani ji se mile...'"
                  className="w-full border rounded-lg p-2.5 text-xs bg-white focus:outline-indigo-500"
                />
                <button
                  onClick={handleProcessVoiceAi}
                  disabled={aiLoading || !aiRawText.trim()}
                  className="w-full py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs shadow transition"
                >
                  {aiLoading ? 'Gemini Parsing Details...' : 'Parse Voice Note & Generate Log'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual / Verify Modal Drawer Form */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 space-y-4 my-8">
            <h2 className="text-lg font-bold">
              {isEditing ? `Edit Officer Log (${formData.officer_id})` : 'Verify & Save Stakeholder Log'}
            </h2>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">State</label>
                  <select
                    className="w-full border rounded p-2 text-sm bg-white"
                    value={isCustomState ? 'Other' : formData.state_name}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'Other') {
                        setIsCustomState(true);
                      } else {
                        setIsCustomState(false);
                        setFormData({ ...formData, state_name: val });
                      }
                    }}
                  >
                    {INDIAN_STATES_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  {isCustomState && (
                    <input
                      required
                      type="text"
                      className="w-full border rounded p-2 text-sm mt-1.5 bg-amber-50/50 border-amber-300"
                      placeholder="Type state name..."
                      value={customStateValue}
                      onChange={(e) => setCustomStateValue(e.target.value)}
                    />
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700">Bank / Entity</label>
                  <input
                    required
                    className="w-full border rounded p-2 text-sm"
                    placeholder="e.g. Central Bank of India"
                    value={formData.bank_organisation}
                    onChange={(e) => setFormData({ ...formData, bank_organisation: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Office Category</label>
                  <select
                    className="w-full border rounded p-2 text-sm bg-white"
                    value={formData.office_type}
                    onChange={(e) => setFormData({ ...formData, office_type: e.target.value as OfficeType })}
                  >
                    <option value="Circle Office (CO)">Circle Office (CO)</option>
                    <option value="Zonal Office (ZO)">Zonal Office (ZO)</option>
                    <option value="Regional Office (RO)">Regional Office (RO)</option>
                    <option value="Head Office (HO)">Head Office (HO)</option>
                    <option value="Branch Office (BO)">Branch Office (BO)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Circle / Office Name</label>
                  <input
                    required
                    className="w-full border rounded p-2 text-sm"
                    placeholder="e.g. Branch Mandideep"
                    value={formData.circle_zone_branch}
                    onChange={(e) => setFormData({ ...formData, circle_zone_branch: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Officer Name</label>
                  <input
                    required
                    className="w-full border rounded p-2 text-sm"
                    placeholder="e.g. Anand Ram Chandani"
                    value={formData.officer_name}
                    onChange={(e) => setFormData({ ...formData, officer_name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Designation</label>
                  <input
                    required
                    className="w-full border rounded p-2 text-sm"
                    placeholder="Chief Manager"
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Contact Number</label>
                  <input
                    className="w-full border rounded p-2 text-sm"
                    placeholder="+91 98765 00000"
                    value={formData.contact_mobile}
                    onChange={(e) => setFormData({ ...formData, contact_mobile: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Official Email</label>
                  <input
                    className="w-full border rounded p-2 text-sm"
                    placeholder="officer@bank.co.in"
                    value={formData.official_email || ''}
                    onChange={(e) => setFormData({ ...formData, official_email: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Department / Section</label>
                  <input
                    className="w-full border rounded p-2 text-sm"
                    placeholder="GA Section / IT / Premises"
                    value={formData.department_section}
                    onChange={(e) => setFormData({ ...formData, department_section: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Office Cabin / Address</label>
                  <input
                    className="w-full border rounded p-2 text-sm"
                    placeholder="Floor 2, Main Cabin"
                    value={formData.office_address_cabin || ''}
                    onChange={(e) => setFormData({ ...formData, office_address_cabin: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Power Level</label>
                  <select
                    className="w-full border rounded p-2 text-sm bg-white"
                    value={formData.power_level}
                    onChange={(e) => {
                      const lvl = Number(e.target.value);
                      let role: PowerRoleType = 'Other';
                      if (lvl === 5) role = 'Decision Maker';
                      else if (lvl === 4) role = 'Recommender';
                      else if (lvl === 3) role = 'Influencer';
                      else if (lvl === 2) role = 'Evaluator';
                      else if (lvl === 1) role = 'Gatekeeper';
                      setFormData({ ...formData, power_level: lvl, power_role_type: role });
                    }}
                  >
                    <option value={5}>5: Decision Maker (GM/Circle Head)</option>
                    <option value={4}>4: Recommender (AGM/DGM)</option>
                    <option value={3}>3: Influencer (Chief Manager)</option>
                    <option value={2}>2: Evaluator (Manager IT/Estate)</option>
                    <option value={1}>1: Gatekeeper (Clerk)</option>
                    <option value={6}>6: Other (External / Contact)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Relationship Warmth</label>
                  <select
                    className="w-full border rounded p-2 text-sm bg-white"
                    value={formData.relationship_warmth}
                    onChange={(e) => setFormData({ ...formData, relationship_warmth: e.target.value as any })}
                  >
                    <option value="Strong Advocate">🟢 Strong Advocate</option>
                    <option value="Warm">🟡 Warm</option>
                    <option value="Neutral">⚪ Neutral</option>
                    <option value="Cold">🔵 Cold</option>
                    <option value="Blocked / Hostile">🔴 Blocked / Hostile</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Meeting Intelligence Note</label>
                <textarea
                  required
                  rows={3}
                  className="w-full border rounded p-2 text-sm"
                  placeholder="Officer remarks, file movement status..."
                  value={formData.meeting_summary}
                  onChange={(e) => setFormData({ ...formData, meeting_summary: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Next Action Item</label>
                  <input
                    required
                    className="w-full border rounded p-2 text-sm"
                    placeholder="Submit sample / Visit"
                    value={formData.next_action_item}
                    onChange={(e) => setFormData({ ...formData, next_action_item: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Target Deadline</label>
                  <input
                    type="date"
                    required
                    className="w-full border rounded p-2 text-sm"
                    value={formData.target_action_date}
                    onChange={(e) => setFormData({ ...formData, target_action_date: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border rounded text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 text-white rounded text-sm font-semibold hover:bg-indigo-700"
                >
                  {isEditing ? 'Update Officer Log' : 'Save Officer Log'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Only: Manage Team Modal */}
      {teamModalOpen && currentUser.role === 'boss' && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-5 border">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <span className="text-2xl">👥</span>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Manage Team & PINs</h2>
                  <p className="text-xs text-slate-500">Naye field executive add karein ya delete karein</p>
                </div>
              </div>
              <button onClick={() => setTeamModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>

            <form onSubmit={handleAddStaff} className="p-4 bg-slate-50 border rounded-xl space-y-3">
              <p className="text-xs font-bold text-slate-800 uppercase tracking-wider">+ Add New Field Member</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Staff Name</label>
                  <input
                    required
                    placeholder="e.g. Rahul Sharma"
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    className="w-full border rounded p-2 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">4-Digit PIN</label>
                  <input
                    required
                    maxLength={4}
                    placeholder="1234"
                    value={newStaffPin}
                    onChange={(e) => setNewStaffPin(e.target.value)}
                    className="w-full border rounded p-2 text-xs font-mono font-bold bg-white text-center"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-slate-600">Role:</label>
                  <select
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value as any)}
                    className="border rounded p-1 text-xs bg-white font-semibold"
                  >
                    <option value="staff">Field Staff</option>
                    <option value="boss">Admin</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition shadow-sm"
                >
                  Create Member
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800 uppercase tracking-wider">Active Team ({usersList.length})</p>
              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {usersList.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between p-2.5 rounded-lg border bg-white shadow-sm"
                  >
                    <div>
                      <h4 className="text-xs font-bold text-slate-800">{u.name}</h4>
                      <span className="text-[10px] font-semibold text-slate-500 uppercase">
                        {u.role === 'boss' ? '👑 Admin' : '👤 Field Staff'}
                      </span>
                    </div>

                    {u.id !== 'user-boss' && (
                      <button
                        onClick={() => handleDeleteStaff(u.id, u.name)}
                        className="px-2 py-1 text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded transition"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}