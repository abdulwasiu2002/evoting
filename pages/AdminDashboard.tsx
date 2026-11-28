
import React, { useEffect, useState } from 'react';
import { 
  User, Candidate, AuditLog, Vote, ElectionSettings, Position, Aspirant, 
  PaymentStatus, OutgoingExecutive, ExecutiveStatus, Election, ElectionStatus, 
  DEFAULT_ELECTION_ID 
} from '../types';
import { ElectionWizard } from '../components/ElectionWizard';
import { 
  Vote as VoteIcon, Calendar, CheckCircle2, AlertTriangle, Layers, 
  PlusCircle, Archive, Trash2, Edit3, Copy, RefreshCw, ChevronDown, 
  Award, ShieldCheck, Users, ExternalLink, Plus, Check, Search, Filter, Clock, Play, Power
} from 'lucide-react';
import { db } from '../services/mockDb';
import { sessionService } from '../services/sessionService';
import { Button } from '../components/Button';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';

export const AdminDashboard: React.FC = () => {
  const currentAdminId = sessionService.getValidUser()?.id || 'admin-1';
  const [activeTab, setActiveTab] = useState<'analytics' | 'elections' | 'pending' | 'aspirants' | 'results' | 'candidates' | 'positions' | 'departments' | 'audit' | 'settings' | 'executives'>('analytics');

  // Multi-Election State
  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>('');
  const [selectedElection, setSelectedElection] = useState<Election | null>(null);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardElection, setWizardElection] = useState<Election | null>(null);
  const [electionActionMsg, setElectionActionMsg] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
  const [electionFilterStatus, setElectionFilterStatus] = useState<string>('all');
  const [electionSearchQuery, setElectionSearchQuery] = useState<string>('');
  const [pendingUsers, setPendingUsers] = useState<User[]>([]);
  const [aspirants, setAspirants] = useState<Aspirant[]>([]);
  const [executives, setExecutives] = useState<OutgoingExecutive[]>([]);
  const [isExecutiveModalOpen, setIsExecutiveModalOpen] = useState(false);
  const [executiveForm, setExecutiveForm] = useState<Partial<OutgoingExecutive>>({});
  const [executivePhotoPreview, setExecutivePhotoPreview] = useState<string | null>(null);
  const [results, setResults] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [departmentStats, setDepartmentStats] = useState<{name: string, count: number}[]>([]);
  const [voterBreakdown, setVoterBreakdown] = useState<{byLevel: {name: string, count: number}[], byDepartment: {name: string, count: number}[]}>({ byLevel: [], byDepartment: [] });
  const [electionStats, setElectionStats] = useState<{totalApproved: number, totalRejected: number, totalPending: number, totalVotesCast: number, distinctVoters: number}>({
      totalApproved: 0, totalRejected: 0, totalPending: 0, totalVotesCast: 0, distinctVoters: 0
  });
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  
  // UI Safety
  const [processingId, setProcessingId] = useState<string | null>(null);
  
  // Real-time Activity Feed State
  const [liveActivity, setLiveActivity] = useState<{id: string, message: string, time: string}[]>([]);

  // Candidate Management State
  const [isCandidateModalOpen, setIsCandidateModalOpen] = useState(false);
  const [isEditingCandidate, setIsEditingCandidate] = useState(false);
  const [candidateForm, setCandidateForm] = useState<Partial<Candidate>>({});
  const [candidatePhotoPreview, setCandidatePhotoPreview] = useState<string | null>(null);

  // Position Management State
  const [newPosition, setNewPosition] = useState({ name: '', price: '0', level: 'All' });

  // Department Management State
  const [newDepartment, setNewDepartment] = useState('');

  // Verification Modal State
  const [verifyingUser, setVerifyingUser] = useState<User | null>(null);
  const [reviewingAspirant, setReviewingAspirant] = useState<Aspirant | null>(null);

  // Settings State
  const [settings, setSettings] = useState<ElectionSettings>({
      startDate: '',
      endDate: '',
      isVotingEnabled: false
  });

  // --- CHART COLORS ---
  const COLORS = ['#10B981', '#6366F1', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#64748B'];

  const fetchElections = async () => {
    try {
      const all = await db.getElections();
      setElections(all);
      let current = all.find(e => e.id === selectedElectionId);
      if (!current) {
        current = all.find(e => e.status === 'live') || all[0] || null;
        if (current) {
          setSelectedElectionId(current.id);
        } else {
          setSelectedElectionId('');
        }
      }
      setSelectedElection(current);
      return all;
    } catch (e) {
      console.error("Error fetching elections:", e);
      return [];
    }
  };

  const handleRestoreBaselineElection = async () => {
    if (!confirm('Verify baseline election record (nacos-election-2024)? If missing, it will be registered as CLOSED with historical dates preserved.')) {
      return;
    }
    try {
      const existing = await db.getElection(DEFAULT_ELECTION_ID);
      if (existing) {
        setElectionActionMsg({
          text: `Baseline election "${existing.title}" already exists (Status: ${existing.status.toUpperCase()}). No changes were made.`,
          type: 'success'
        });
        await fetchElections();
        setTimeout(() => setElectionActionMsg(null), 4000);
        return;
      }

      setElectionActionMsg({ text: 'Registering historical NACOS 2024/2025 baseline election as closed...', type: 'success' });
      const created = await db.createElection(currentAdminId, {
        id: DEFAULT_ELECTION_ID,
        title: 'NACOS General Elections 2024/2025',
        session: '2024/2025',
        academicSession: '2024/2025',
        description: 'Historical baseline executive election for the Nigeria Association of Computing Students (NACOS).',
        startDate: '2024-05-01',
        endDate: '2026-11-08',
        status: 'closed',
        isVotingEnabled: false,
        eligibleLevels: ['All'],
        eligibleDepartments: ['All'],
        aspirantRegistrationOpen: false,
        aspirantFeeRequired: true,
        minCgpaRequirement: '2.50',
        allowConcurrentLive: false,
        createdBy: currentAdminId
      });
      await fetchElections();
      setSelectedElectionId(created.id);
      setSelectedElection(created);
      setElectionActionMsg({ text: 'Baseline election registered cleanly in closed historical state.', type: 'success' });
      setTimeout(() => setElectionActionMsg(null), 4000);
    } catch (err: any) {
      setElectionActionMsg({ text: `Failed to register baseline election: ${err.message}`, type: 'error' });
    }
  };

  const handleSwitchElection = (electionId: string) => {
    setSelectedElectionId(electionId);
    const target = elections.find(e => e.id === electionId) || null;
    setSelectedElection(target);
    setElectionActionMsg({ text: `Switched dashboard scope to "${target?.title || electionId}"`, type: 'success' });
    setTimeout(() => setElectionActionMsg(null), 3000);
  };

  const handleOpenWizard = (electionToEdit?: Election | null) => {
    setWizardElection(electionToEdit || null);
    setIsWizardOpen(true);
  };

  const handleSaveWizardElection = async (electionData: Omit<Election, 'createdAt' | 'updatedAt'>, newPositions?: Position[]) => {
    try {
      const existing = elections.find(e => e.id === electionData.id);
      let saved: Election;
      if (existing) {
        saved = await db.updateElection(currentAdminId, electionData);
      } else {
        saved = await db.createElection(currentAdminId, electionData);
      }

      if (newPositions) {
        await db.syncElectionPositions(currentAdminId, saved.id, newPositions);
      }

      await fetchElections();
      setSelectedElectionId(saved.id);
      setSelectedElection(saved);
      await fetchPositions(saved.id);
      setIsWizardOpen(false);
      setWizardElection(null);
      setElectionActionMsg({ text: `Election "${saved.title}" saved successfully!`, type: 'success' });
      setTimeout(() => setElectionActionMsg(null), 4000);
    } catch (err: any) {
      throw err;
    }
  };

  const handleStatusChange = async (electionId: string, newStatus: ElectionStatus) => {
    try {
      await db.setElectionStatus(currentAdminId, electionId, newStatus);
      await fetchElections();
      setElectionActionMsg({ text: `Election status updated to "${newStatus.toUpperCase()}"`, type: 'success' });
      setTimeout(() => setElectionActionMsg(null), 3000);
    } catch (err: any) {
      setElectionActionMsg({ text: `Error changing election status: ${err.message}`, type: 'error' });
    }
  };

  const handleArchiveElection = async (electionId: string) => {
    if (confirm("Archive this election? It will become read-only and preserved for historical reporting.")) {
      try {
        await db.archiveElection(currentAdminId, electionId);
        await fetchElections();
        setElectionActionMsg({ text: "Election archived successfully.", type: 'success' });
        setTimeout(() => setElectionActionMsg(null), 3000);
      } catch (err: any) {
        setElectionActionMsg({ text: `Error archiving election: ${err.message}`, type: 'error' });
      }
    }
  };

  const handleDeleteElection = async (electionId: string) => {
    if (confirm("Are you sure you want to delete this election draft? If votes exist, deletion will be blocked.")) {
      try {
        await db.deleteElection(currentAdminId, electionId);
        await fetchElections();
        setElectionActionMsg({ text: "Election deleted successfully.", type: 'success' });
        setTimeout(() => setElectionActionMsg(null), 3000);
      } catch (err: any) {
        setElectionActionMsg({ text: err.message, type: 'error' });
      }
    }
  };

  const handleDuplicateElection = async (source: Election) => {
    const cloneId = `election-${Date.now().toString(36)}`;
    const sessionValue = source.academicSession || source.session || '2025/2026';
    const clonedData: Omit<Election, 'createdAt' | 'updatedAt'> = {
      id: cloneId,
      title: `${source.title} (Clone)`,
      academicSession: sessionValue,
      session: sessionValue,
      description: `Cloned from ${source.title}`,
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      status: 'draft',
      isVotingEnabled: false,
      eligibleLevels: source.eligibleLevels,
      eligibleDepartments: source.eligibleDepartments,
      aspirantRegistrationOpen: source.aspirantRegistrationOpen,
      aspirantFeeRequired: source.aspirantFeeRequired,
      minCgpaRequirement: source.minCgpaRequirement || '2.50',
      allowConcurrentLive: source.allowConcurrentLive,
      createdBy: currentAdminId
    };

    try {
      const sourcePositions = await db.getPositions(source.id);
      const newElection = await db.createElection(currentAdminId, clonedData);
      for (const pos of sourcePositions) {
        await db.addPosition(currentAdminId, pos.name, pos.price, pos.eligibleLevel, newElection.id);
      }
      await fetchElections();
      setSelectedElectionId(newElection.id);
      setSelectedElection(newElection);
      setElectionActionMsg({ text: `Cloned into new draft election "${newElection.title}"`, type: 'success' });
      setTimeout(() => setElectionActionMsg(null), 4000);
    } catch (err: any) {
      setElectionActionMsg({ text: `Failed to duplicate election: ${err.message}`, type: 'error' });
    }
  };

  const fetchPending = async () => {
    const users = await db.getPendingUsers();
    setPendingUsers(users);
  };

  const fetchAspirants = async (electionId = selectedElectionId) => {
    const asps = await db.getAspirants(electionId);
    setAspirants(asps);
  };

  const [candidatesLoading, setCandidatesLoading] = useState(false);

  const fetchCandidates = async (electionId = selectedElectionId) => {
    setCandidatesLoading(true);
    try {
      const cands = await db.getCandidates(electionId);
      setCandidates(cands);
      return cands;
    } finally {
      setCandidatesLoading(false);
    }
  };

  const fetchPositions = async (electionId = selectedElectionId) => {
    const pos = await db.getPositions(electionId);
    setPositions(pos);
  };

  const fetchDepartments = async () => {
    const depts = await db.getDepartments();
    setDepartments(depts);
  };

  const fetchResults = async (electionId = selectedElectionId) => {
    const currentCandidates = await (db.getVotingCandidates ? db.getVotingCandidates(electionId) : db.getCandidates(electionId));
    setCandidates(currentCandidates);
    const res = await db.getResults(electionId);
    
    // Merge votes with candidate names for chart
    const chartData = currentCandidates.map(c => {
        const votes = res.find(r => r.candidateId === c.id);
        return {
            name: c.name,
            position: c.position,
            votes: votes ? votes.count : 0
        };
    });
    setResults(chartData);
    return chartData;
  };

  const fetchDepartmentStats = async (electionId = selectedElectionId) => {
      const stats = await db.getDepartmentStats(electionId);
      setDepartmentStats(stats);
  }

  const fetchVoterBreakdown = async (electionId = selectedElectionId) => {
      const breakdown = await db.getVoterBreakdown(electionId);
      setVoterBreakdown(breakdown);
  }

  const fetchElectionStats = async (electionId = selectedElectionId) => {
      const stats = await db.getElectionStats(electionId);
      setElectionStats(stats);
  }

  const fetchAudit = async (electionId = selectedElectionId) => {
      const audit = await db.getAuditLogs(currentAdminId, electionId);
      setLogs(audit);
  }

  const fetchSettings = async (electionId = selectedElectionId) => {
      const s = await db.getElectionSettings(electionId);
      setSettings(s);
  }

  useEffect(() => {
    fetchElections();
  }, []);

  useEffect(() => {
    if (activeTab === 'elections') {
      fetchElections();
    }
    if (activeTab === 'pending') {
      fetchPending();
      const unsubscribe = db.subscribe('user_update', () => {
        fetchPending();
      });
      return unsubscribe;
    }

    if (!selectedElectionId) {
      if (activeTab === 'departments') fetchDepartments();
      if (activeTab === 'executives') fetchExecutives();
      return;
    }

    if (activeTab === 'aspirants') {
        fetchAspirants();
    }
    
    if (activeTab === 'results') {
      fetchResults();
      const unsubscribe = db.connectToLiveUpdates('vote_update', (data: Vote | null) => {
        fetchResults(); 
        const time = new Date().toLocaleTimeString();
        let message = "Vote count updated";
        if (data && data.position) {
            message = `New vote cast for ${data.position}`;
        } else if (data === null) {
            message = "Incoming vote detected (synced)";
        }
        setLiveActivity(prev => [
            { id: Date.now().toString() + Math.random(), message, time }, 
            ...prev
        ].slice(1, 16)); 
      });
      return unsubscribe;
    }

    if (activeTab === 'analytics') {
        fetchResults();
        fetchDepartmentStats(selectedElectionId);
        fetchVoterBreakdown(selectedElectionId);
        fetchElectionStats(selectedElectionId);
        fetchAudit(selectedElectionId); 
    }

    if (activeTab === 'candidates') {
      fetchCandidates();
      fetchPositions(); 
      fetchDepartments(); 
    }

    if (activeTab === 'positions') {
      fetchPositions();
    }

    if (activeTab === 'departments') {
      fetchDepartments();
    }
    
    if (activeTab === 'audit') fetchAudit();
    
    if (activeTab === 'settings') fetchSettings();

    if (activeTab === 'executives') {
        fetchExecutives();
        fetchPositions();
    }

  }, [activeTab, selectedElectionId]);

  const fetchExecutives = async () => {
      const execs = await db.getOutgoingExecutives();
      setExecutives(execs);
  };

  const handleApproval = async (userId: string, approve: boolean) => {
    const reason = !approve ? prompt("Reason for rejection?") : undefined;
    if (!approve && reason === null) return; 
    
    setProcessingId(userId);
    try {
        await db.processRegistration(currentAdminId, userId, approve, reason || undefined);
        setVerifyingUser(null);
        fetchPending(); 
    } catch (e: any) {
        alert(e.message);
    } finally {
        setProcessingId(null);
    }
  };

  const handleAspirantApproval = async (aspirantId: string, approve: boolean) => {
      if (approve) {
           const asp = aspirants.find(a => a.id === aspirantId);
           if (asp && asp.paymentStatus !== PaymentStatus.PAID) {
               alert("Cannot approve: Payment not verified. Please verify payment first.");
               return;
           }
      }

      if (confirm(approve ? "Approve this aspirant? They will immediately become a candidate visible to voters." : "Reject this application?")) {
          setProcessingId(aspirantId);
          try {
              await db.processAspirant(currentAdminId, aspirantId, approve);
              setReviewingAspirant(null);
              fetchAspirants();
          } catch (e: any) {
              alert(e.message);
          } finally {
              setProcessingId(null);
          }
      }
  };

  const handleVerifyPayment = async (aspirantId: string) => {
      if (confirm("Confirm that you have received payment from this aspirant?")) {
          setProcessingId(aspirantId);
          try {
              await db.verifyPayment(currentAdminId, aspirantId);
              fetchAspirants();
              if (reviewingAspirant?.id === aspirantId) {
                  setReviewingAspirant(prev => prev ? ({...prev, paymentStatus: PaymentStatus.PAID}) : null);
              }
          } catch (e: any) {
              alert(e.message);
          } finally {
              setProcessingId(null);
          }
      }
  };

  const openAddCandidate = () => {
    setCandidateForm({
      name: '',
      matricNo: '',
      department: departments[0] || '',
      position: positions[0]?.name || '',
      manifesto: '',
      photoUrl: ''
    });
    setCandidatePhotoPreview(null);
    setIsEditingCandidate(false);
    setIsCandidateModalOpen(true);
  };

  const openEditCandidate = (candidate: Candidate) => {
    setCandidateForm({ ...candidate });
    setCandidatePhotoPreview(candidate.photoUrl);
    setIsEditingCandidate(true);
    setIsCandidateModalOpen(true);
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
          const reader = new FileReader();
          reader.onloadend = () => {
              const base64String = reader.result as string;
              setCandidateForm(prev => ({ ...prev, photoUrl: base64String }));
              setCandidatePhotoPreview(base64String);
          };
          reader.readAsDataURL(file);
      }
  };

  const handleSaveCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const finalForm = {
        ...candidateForm,
        photoUrl: candidateForm.photoUrl || 'https://via.placeholder.com/200?text=No+Photo'
    };
    try {
      if (isEditingCandidate && finalForm.id) {
        await db.updateCandidate(currentAdminId, { ...(finalForm as Candidate), electionId: selectedElectionId }, selectedElectionId);
      } else {
        await db.addCandidate(currentAdminId, { ...(finalForm as Omit<Candidate, 'id'>), electionId: selectedElectionId }, selectedElectionId);
      }
      setIsCandidateModalOpen(false);
      fetchCandidates();
    } catch (err: any) {
      alert("Error saving candidate: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCandidate = async (id: string) => {
    if (window.confirm("Are you sure you want to delete this candidate? This cannot be undone.")) {
      try {
        await db.removeCandidate(currentAdminId, id, selectedElectionId);
        fetchCandidates(selectedElectionId);
      } catch (err: any) {
        alert(err.message);
      }
    }
  };

  const handleAddPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPosition.name.trim()) return;
    try {
      await db.addPosition(currentAdminId, newPosition.name.trim(), Number(newPosition.price), newPosition.level, selectedElectionId);
      setNewPosition({ name: '', price: '0', level: 'All' });
      fetchPositions(selectedElectionId);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleRemovePosition = async (name: string) => {
    if (window.confirm(`Delete position "${name}"? Positions with existing candidates or votes cannot be removed.`)) {
      try {
        await db.removePosition(currentAdminId, name, selectedElectionId);
        fetchPositions(selectedElectionId);
      } catch (err: any) {
        alert(err.message);
      }
    }
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDepartment.trim()) return;
    try {
      await db.addDepartment(currentAdminId, newDepartment.trim());
      setNewDepartment('');
      fetchDepartments();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleRemoveDepartment = async (name: string) => {
    if (window.confirm(`Delete department "${name}"?`)) {
      try {
        await db.removeDepartment(currentAdminId, name);
        fetchDepartments();
      } catch (err: any) {
        alert(err.message);
      }
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoading(true);
      try {
          await db.updateElectionSettings(currentAdminId, { ...settings, electionId: selectedElectionId }, selectedElectionId);
          setElectionActionMsg({ text: "Election settings updated successfully.", type: 'success' });
          setTimeout(() => setElectionActionMsg(null), 3000);
      } catch (err: any) {
          alert("Error updating settings: " + err.message);
      } finally {
          setLoading(false);
      }
  }

  const openAddExecutive = () => {
      setExecutiveForm({
         fullName: '',
         position: positions[0]?.name || '',
         session: '2025/2026 Administration',
         startDate: '',
         endDate: '',
         biography: '',
         achievements: '',
         appreciationMessage: '',
         quote: '',
         profileImage: '',
         status: ExecutiveStatus.OUTGOING
      });
      setExecutivePhotoPreview(null);
      setIsExecutiveModalOpen(true);
  };

  const openEditExecutive = (exec: OutgoingExecutive) => {
      setExecutiveForm({...exec});
      setExecutivePhotoPreview(exec.profileImage);
      setIsExecutiveModalOpen(true);
  }

  const handleDeleteExecutive = async (id: string) => {
      if (confirm('Are you sure you want to delete this executive?')) {
          await db.deleteOutgoingExecutive(currentAdminId, id);
          fetchExecutives();
      }
  }

  const handleExecutivePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
          const reader = new FileReader();
          reader.onloadend = () => {
              const base64String = reader.result as string;
              setExecutiveForm(prev => ({ ...prev, profileImage: base64String }));
              setExecutivePhotoPreview(base64String);
          };
          reader.readAsDataURL(file);
      }
  };

  const handleSaveExecutive = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoading(true);
      const finalForm = {
          ...executiveForm,
          profileImage: executiveForm.profileImage || 'https://via.placeholder.com/400x500?text=No+Photo'
      };
      try {
          if (finalForm.id) {
              await db.updateOutgoingExecutive(currentAdminId, finalForm as OutgoingExecutive);
          } else {
              await db.addOutgoingExecutive(currentAdminId, finalForm as Omit<OutgoingExecutive, 'id'|'createdAt'>);
          }
          setIsExecutiveModalOpen(false);
          fetchExecutives();
      } catch (err: any) {
          alert("Error saving executive: " + err.message);
      } finally {
          setLoading(false);
      }
  }

  const generatePDFReport = async () => {
    setIsGeneratingReport(true);
    try {
        // Fetch fresh up-to-date data
        const [freshResults, freshCandidates, freshPositions, freshDeptStats, freshSettings, freshDepts, freshBreakdown, freshStats] = await Promise.all([
             db.getResults(selectedElectionId),
             db.getCandidates(selectedElectionId),
             db.getPositions(selectedElectionId),
             db.getDepartmentStats(selectedElectionId),
             db.getElectionSettings(selectedElectionId),
             db.getDepartments(),
             db.getVoterBreakdown(selectedElectionId),
             db.getElectionStats(selectedElectionId)
        ]);

        const doc = new jsPDF();
        const pageWidth = doc.internal.pageSize.getWidth();
        
        // Merge candidates with their votes
        const candidatesWithVotes = freshCandidates.map(c => {
            const v = freshResults.find(r => r.candidateId === c.id);
            return {
                ...c,
                votes: v ? v.count : 0
            };
        });

        const currentTotalVotes = freshStats.totalVotesCast;
        const currentTotalRegistered = freshStats.totalApproved;
        const currentRejected = freshStats.totalRejected;
        const currentPending = freshStats.totalPending;
        const currentDistinctVoters = freshStats.distinctVoters;
        
        const turnoutPercentage = currentTotalRegistered > 0 
            ? Math.round((currentDistinctVoters / currentTotalRegistered) * 100) 
            : 0;

        // Position names to evaluate
        const positionNames: string[] = [];
        freshPositions.forEach(p => {
            if (!positionNames.some(pn => pn.toLowerCase() === p.name.toLowerCase())) {
                positionNames.push(p.name);
            }
        });
        freshCandidates.forEach(c => {
            if (!positionNames.some(pn => pn.toLowerCase() === c.position.toLowerCase())) {
                positionNames.push(c.position);
            }
        });

        // Determine Winners for each position
        const winnersList: {
            position: string;
            winnerName: string;
            department: string;
            matricNo: string;
            votes: string;
            status: string;
            isUnopposed: boolean;
            isTie: boolean;
        }[] = [];

        positionNames.forEach(posName => {
            const posCandidates = candidatesWithVotes.filter(
                c => c.position.trim().toLowerCase() === posName.trim().toLowerCase()
            );

            if (posCandidates.length === 0) {
                winnersList.push({
                    position: posName,
                    winnerName: "No Candidate Registered",
                    department: "-",
                    matricNo: "-",
                    votes: "-",
                    status: "Vacant (No Contestant)",
                    isUnopposed: false,
                    isTie: false
                });
            } else if (posCandidates.length === 1) {
                // Single candidate who contested for this position -> won the election
                const singleCand = posCandidates[0];
                winnersList.push({
                    position: posName,
                    winnerName: singleCand.name,
                    department: singleCand.department || 'N/A',
                    matricNo: singleCand.matricNo || 'N/A',
                    votes: `${singleCand.votes} votes`,
                    status: "Elected Winner (Unopposed)",
                    isUnopposed: true,
                    isTie: false
                });
            } else {
                // Multiple candidates contested -> determine highest vote getter
                posCandidates.sort((a, b) => b.votes - a.votes);
                const totalPosVotes = posCandidates.reduce((sum, c) => sum + c.votes, 0);
                const highestVotes = posCandidates[0].votes;
                const topCandidates = posCandidates.filter(c => c.votes === highestVotes);

                if (topCandidates.length === 1) {
                    const winner = topCandidates[0];
                    const percentage = totalPosVotes > 0 ? Math.round((winner.votes / totalPosVotes) * 100) : 0;
                    winnersList.push({
                        position: posName,
                        winnerName: winner.name,
                        department: winner.department || 'N/A',
                        matricNo: winner.matricNo || 'N/A',
                        votes: `${winner.votes} votes (${percentage}%)`,
                        status: "Declared Winner (Highest Votes)",
                        isUnopposed: false,
                        isTie: false
                    });
                } else {
                    // Tie between top candidates
                    const names = topCandidates.map(c => c.name).join(" / ");
                    winnersList.push({
                        position: posName,
                        winnerName: names,
                        department: "Multiple",
                        matricNo: "-",
                        votes: `${highestVotes} votes each`,
                        status: "Tie (Equal Votes for 1st)",
                        isUnopposed: false,
                        isTie: true
                    });
                }
            }
        });

        // --- PDF HEADER (Green Banner) ---
        doc.setFillColor(4, 120, 87); // Emerald-700 (#047857)
        doc.rect(0, 0, pageWidth, 42, 'F');
        
        doc.setFontSize(16);
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.text("NIGERIA ASSOCIATION OF COMPUTING STUDENTS (NACOS)", pageWidth / 2, 16, { align: 'center' });
        
        doc.setFontSize(12);
        doc.setFont("helvetica", "bold");
        doc.text("OFFICIAL ELECTION REPORT & DECLARATION OF WINNERS", pageWidth / 2, 26, { align: 'center' });
        
        doc.setFontSize(9);
        doc.setFont("helvetica", "normal");
        doc.text(`Generated on: ${new Date().toLocaleString()}  |  System Status: ${freshSettings.isVotingEnabled ? 'Active Voting' : 'Election Concluded'}`, pageWidth / 2, 35, { align: 'center' });

        // --- EXECUTIVE SUMMARY SECTION ---
        doc.setTextColor(30, 41, 59);
        doc.setFontSize(12);
        doc.setFont("helvetica", "bold");
        doc.text("1. ELECTION EXECUTIVE SUMMARY", 14, 52);

        // Summary Card Box
        doc.setDrawColor(226, 232, 240);
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14, 56, pageWidth - 28, 26, 3, 3, 'FD');

        doc.setFontSize(9.5);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);
        
        const sumY = 64;
        doc.text(`• Total Approved/Registered Voters: ${currentTotalRegistered}`, 20, sumY);
        doc.text(`• Rejected Voters: ${currentRejected}`, 20, sumY + 6);
        doc.text(`• Pending Voters: ${currentPending}`, 20, sumY + 12);
        
        doc.text(`• Distinct Approved Voters Who Voted: ${currentDistinctVoters}`, 110, sumY);
        doc.text(`• Total Votes Cast (All Positions): ${currentTotalVotes}`, 110, sumY + 6);
        doc.text(`• Overall Voter Turnout: ${turnoutPercentage}%`, 110, sumY + 12);
        
        doc.text(`• Total Positions Contested: ${positionNames.length}`, 20, sumY + 22);
        doc.text(`• Total Candidates: ${freshCandidates.length}`, 20, sumY + 28);
        doc.text(`• Election State: ${freshSettings.isVotingEnabled ? 'Voting In Progress' : 'Concluded & Certified'}`, 110, sumY + 22);

        // --- SECTION 2: OFFICIAL WINNERS TABLE ---
        doc.setFontSize(12);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(4, 120, 87);
        doc.text("2. OFFICIAL ELECTION WINNERS (ELECTED CANDIDATES)", 14, 102);

        doc.setFontSize(8.5);
        doc.setFont("helvetica", "italic");
        doc.setTextColor(100, 116, 139);
        doc.text("Official declaration of winning candidates. Contested winners and single-candidate (unopposed) winners are indicated.", 14, 107);

        const winnersTableRows = winnersList.map((w, index) => [
            index + 1,
            w.position,
            w.winnerName,
            w.department,
            w.votes,
            w.status
        ]);

        autoTable(doc, {
            startY: 111,
            head: [["#", "Position", "Elected Candidate", "Department", "Votes Won", "Electoral Status"]],
            body: winnersTableRows,
            theme: 'grid',
            headStyles: { 
                fillColor: [4, 120, 87], 
                textColor: [255, 255, 255], 
                fontStyle: 'bold',
                fontSize: 9,
                halign: 'left'
            },
            bodyStyles: {
                fontSize: 8.5,
                textColor: [30, 41, 59]
            },
            columnStyles: {
                0: { cellWidth: 10, halign: 'center' },
                1: { cellWidth: 38, fontStyle: 'bold' },
                2: { cellWidth: 42, fontStyle: 'bold' },
                3: { cellWidth: 30 },
                4: { cellWidth: 28, halign: 'center' },
                5: { cellWidth: 36, fontStyle: 'bold' }
            },
            didParseCell: (data) => {
                if (data.section === 'body') {
                    const statusText = data.row.raw[5] as string;
                    if (statusText?.includes('Winner') || statusText?.includes('Elected')) {
                        data.cell.styles.fillColor = [240, 253, 244]; // Light emerald tint for winners
                    } else if (statusText?.includes('Tie')) {
                        data.cell.styles.fillColor = [254, 243, 199]; // Light amber for tie
                    }
                }
            }
        });

        // --- SECTION 3: DETAILED CANDIDATES BREAKDOWN TABLE ---
        const detailedStartY = (doc as any).lastAutoTable.finalY + 14;
        
        doc.setFontSize(12);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(30, 41, 59);
        doc.text("3. DETAILED RESULTS BREAKDOWN (ALL CANDIDATES)", 14, detailedStartY);

        const allCandidatesRows: any[] = [];
        positionNames.forEach(posName => {
            const posCandidates = candidatesWithVotes.filter(
                c => c.position.trim().toLowerCase() === posName.trim().toLowerCase()
            );
            posCandidates.sort((a, b) => b.votes - a.votes);
            const totalPosVotes = posCandidates.reduce((sum, c) => sum + c.votes, 0);
            const maxVotes = posCandidates.length > 0 ? posCandidates[0].votes : 0;

            posCandidates.forEach((c) => {
                const pct = totalPosVotes > 0 ? `${((c.votes / totalPosVotes) * 100).toFixed(1)}%` : '0.0%';
                let resultBadge = "Contestant";
                if (posCandidates.length === 1) {
                    resultBadge = "WINNER (Unopposed)";
                } else if (c.votes === maxVotes && maxVotes > 0) {
                    const topCount = posCandidates.filter(tc => tc.votes === maxVotes).length;
                    resultBadge = topCount > 1 ? "TIED WINNER" : "WINNER";
                } else {
                    resultBadge = "Runner-up";
                }

                allCandidatesRows.push([
                    posName,
                    c.name,
                    c.matricNo || 'N/A',
                    c.department || 'N/A',
                    c.votes,
                    pct,
                    resultBadge
                ]);
            });
        });

        autoTable(doc, {
            startY: detailedStartY + 5,
            head: [["Position", "Candidate Name", "Matric No.", "Department", "Votes", "Vote %", "Outcome"]],
            body: allCandidatesRows,
            theme: 'striped',
            headStyles: { 
                fillColor: [75, 85, 99], 
                textColor: [255, 255, 255], 
                fontStyle: 'bold',
                fontSize: 8.5
            },
            bodyStyles: {
                fontSize: 8,
                textColor: [30, 41, 59]
            },
            columnStyles: {
                0: { cellWidth: 35 },
                1: { cellWidth: 38, fontStyle: 'bold' },
                2: { cellWidth: 26 },
                3: { cellWidth: 26 },
                4: { cellWidth: 16, halign: 'center' },
                5: { cellWidth: 18, halign: 'center' },
                6: { cellWidth: 25, fontStyle: 'bold' }
            },
            didParseCell: (data) => {
                if (data.section === 'body' && data.column.index === 6) {
                    const val = data.cell.raw as string;
                    if (val?.includes('WINNER')) {
                        data.cell.styles.textColor = [4, 120, 87];
                    }
                }
            }
        });

        // --- SECTION 4: DEPARTMENT BREAKDOWN TABLE ---
        const deptStartY = (doc as any).lastAutoTable.finalY + 14;

        // Check if new page is needed for department table & signatures
        if (deptStartY > 220) {
            doc.addPage();
            doc.setFontSize(12);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(30, 41, 59);
            doc.text("4. VOTER REGISTRATION BY DEPARTMENT", 14, 20);
        } else {
            doc.setFontSize(12);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(30, 41, 59);
            doc.text("4. VOTER REGISTRATION BY DEPARTMENT", 14, deptStartY);
        }

        const deptRows = freshDeptStats.map(d => [
            d.name, 
            d.count, 
            currentTotalRegistered > 0 ? `${((d.count / currentTotalRegistered) * 100).toFixed(1)}%` : '0%'
        ]);
        
        autoTable(doc, {
            startY: deptStartY > 220 ? 25 : deptStartY + 5,
            head: [["Department Name", "Registered Voters", "Share %"]],
            body: deptRows,
            theme: 'grid',
            headStyles: { fillColor: [71, 85, 105], fontSize: 8.5 },
            bodyStyles: { fontSize: 8 }
        });

        // --- OFFICIAL CERTIFICATION / SIGN-OFF BLOCK ---
        const signStartY = (doc as any).lastAutoTable.finalY + 16;
        const finalSignY = signStartY > 240 ? (doc.addPage(), 30) : signStartY;

        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(30, 41, 59);
        doc.text("OFFICIAL CERTIFICATION & ENDORSEMENT", 14, finalSignY);

        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text("We hereby certify that the results and winners declared herein are true and accurate as recorded by the NACOS Electronic Voting System.", 14, finalSignY + 6);

        const sigLineY = finalSignY + 26;
        
        // Chairman signature line
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.5);
        doc.line(14, sigLineY, 80, sigLineY);
        doc.setFontSize(8);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(30, 41, 59);
        doc.text("ELCOM Chairman", 14, sigLineY + 5);
        doc.setFont("helvetica", "normal");
        doc.text("Signature & Date", 14, sigLineY + 9);

        // Staff Adviser signature line
        doc.line(110, sigLineY, 180, sigLineY);
        doc.setFont("helvetica", "bold");
        doc.text("Staff Adviser / Electoral Patron", 110, sigLineY + 5);
        doc.setFont("helvetica", "normal");
        doc.text("Signature & Date", 110, sigLineY + 9);

        // Page Numbers on all pages
        const totalPageCount = (doc as any).internal.getNumberOfPages();
        for(let i = 1; i <= totalPageCount; i++) {
            doc.setPage(i);
            doc.setFontSize(8);
            doc.setTextColor(148, 163, 184);
            doc.text(`Page ${i} of ${totalPageCount} - NACOS E-Voting System Official Report`, pageWidth / 2, doc.internal.pageSize.getHeight() - 10, { align: 'center' });
        }
        
        doc.save("NACOS_Official_Election_Report_Winners.pdf");
    } catch (error: any) {
        console.error(error);
        alert(`Failed to generate report: ${error.message}`);
    } finally {
        setIsGeneratingReport(false);
    }
  };

  const exportExcelCSV = () => {
    let csvContent = "data:text/csv;charset=utf-8,";
    csvContent += "Candidate,Position,Votes\n";
    results.forEach(row => {
        csvContent += `${row.name},${row.position},${row.votes}\n`;
    });
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "election_results.csv");
    document.body.appendChild(link);
    link.click();
  };

  const totalVotes = electionStats.totalVotesCast;
  const totalRegistered = electionStats.totalApproved;
  const totalRejected = electionStats.totalRejected;
  const distinctVotersCount = electionStats.distinctVoters;
  
  const pendingAspirants = aspirants.filter(a => a.status === 'pending');
  const approvedAspirants = aspirants.filter(a => a.status === 'approved');

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white p-3 border border-slate-100 shadow-xl rounded-lg text-sm">
          <p className="font-bold text-slate-800">{label}</p>
          <p className="text-emerald-600 font-medium">Votes: {payload[0].value}</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-slate-50 min-h-screen pb-10">
      {/* Top Header */}
      <div className="mb-8 flex flex-col md:flex-row justify-between items-center bg-white p-6 rounded-xl shadow-sm border border-slate-100">
        <div>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Admin Console</h1>
            <p className="text-slate-500 text-sm mt-1">Manage elections, candidates, and view real-time analytics.</p>
        </div>
        <div className="flex gap-3 mt-4 md:mt-0 items-center flex-wrap">
            <Button
              variant="primary"
              size="sm"
              onClick={() => handleOpenWizard(null)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm flex items-center gap-2 py-2 px-4 rounded-xl text-sm transition-all"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Create New Election</span>
            </Button>
            <span className="bg-emerald-50 text-emerald-700 text-xs font-bold px-3 py-1.5 rounded-full border border-emerald-200 flex items-center">
                <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2 animate-pulse"></span>
                System Active
            </span>
            <span className="bg-slate-100 text-slate-600 text-xs font-bold px-3 py-1.5 rounded-full border border-slate-200">
                Admin Access
            </span>
        </div>
      </div>

      {/* ELECTION SCOPE BANNER & SWITCHER */}
      <div className="bg-slate-900 text-white p-4 sm:p-5 rounded-2xl shadow-md border border-slate-800 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
            <VoteIcon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Dashboard Scope</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                selectedElection?.status === 'live' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' :
                selectedElection?.status === 'scheduled' ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30' :
                selectedElection?.status === 'closed' ? 'bg-slate-700 text-slate-300 border border-slate-600' :
                selectedElection?.status === 'archived' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30' :
                'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}>
                {selectedElection?.status === 'live' && <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1"></span>}
                {selectedElection?.status?.toUpperCase() || 'NO ELECTION'}
              </span>
              <span className="text-xs text-slate-400">Session: <strong className="text-white">{selectedElection?.academicSession || selectedElection?.session || '—'}</strong></span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white mt-0.5 truncate">
              {selectedElection?.title || 'No Election Selected'}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {elections.length === 0 ? (
            <Button
              variant="primary"
              size="sm"
              onClick={handleRestoreBaselineElection}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs py-1.5"
            >
              Restore 2024/2025 Baseline (Closed)
            </Button>
          ) : (
            <select
              value={selectedElectionId}
              onChange={(e) => handleSwitchElection(e.target.value)}
              className="bg-slate-800 text-white text-xs font-semibold px-3 py-2 rounded-xl border border-slate-700 outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
            >
              {elections.map((el) => (
                <option key={el.id} value={el.id}>
                  [{el.status.toUpperCase()}] {el.title} ({el.academicSession || el.session})
                </option>
              ))}
            </select>
          )}

          {selectedElection && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleOpenWizard(selectedElection)}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700 text-xs py-1.5"
            >
              <Edit3 className="w-3.5 h-3.5 mr-1" />
              Configure
            </Button>
          )}

          <Button
            variant="primary"
            size="sm"
            onClick={() => handleOpenWizard(null)}
            className="bg-emerald-600 hover:bg-emerald-700 text-xs py-1.5"
          >
            <PlusCircle className="w-3.5 h-3.5 mr-1" />
            New Election
          </Button>
        </div>
      </div>

      {electionActionMsg && (
        <div className={`mb-6 p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
          electionActionMsg.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          <span>{electionActionMsg.text}</span>
          <button onClick={() => setElectionActionMsg(null)} className="text-slate-400 hover:text-slate-600">×</button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-gray-200 mb-6 overflow-x-auto">
        <nav className="-mb-px flex space-x-4 sm:space-x-6">
          {['analytics', 'elections', 'pending', 'aspirants', 'results', 'candidates', 'positions', 'departments', 'audit', 'settings', 'executives'].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab as any)}
              className={`${
                activeTab === tab
                  ? 'border-emerald-500 text-emerald-600 bg-emerald-50/50'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              } whitespace-nowrap py-3.5 px-4 border-b-2 font-medium text-sm transition-colors rounded-t-lg flex items-center gap-2`}
            >
              {tab === 'elections' ? (
                <>
                  <VoteIcon className="w-4 h-4 text-emerald-600" />
                  <span className="font-semibold text-slate-800">Elections Management</span>
                  <span className="ml-1 bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full text-xs font-bold">
                    {elections.length}
                  </span>
                  {elections.some(e => e.status === 'live') && (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse ml-0.5" title="Live Election Active"></span>
                  )}
                </>
              ) : (
                <>
                  <span className="capitalize">{tab}</span>
                  {tab === 'pending' && pendingUsers.length > 0 && <span className="bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full text-xs font-bold">{pendingUsers.length}</span>}
                  {tab === 'aspirants' && pendingAspirants.length > 0 && <span className="bg-yellow-100 text-yellow-700 px-1.5 py-0.5 rounded-full text-xs font-bold">{pendingAspirants.length}</span>}
                </>
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* ANALYTICS TAB */}
      {activeTab === 'analytics' && (
          <div className="space-y-8 animate-fade-in-up">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                  <div className="relative overflow-hidden bg-white p-6 rounded-2xl shadow-sm border border-slate-100 group hover:shadow-md transition-shadow">
                      <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                           <svg className="w-24 h-24 text-blue-500" fill="currentColor" viewBox="0 0 20 20"><path d="M13 6a3 3 0 11-6 0 3 3 0 016 0zM18 8a2 2 0 11-4 0 2 2 0 014 0zM14 15a4 4 0 00-8 0v3h8v-3zM6 8a2 2 0 11-4 0 2 2 0 014 0zM16 18v-3a5.972 5.972 0 00-.75-2.906A3.005 3.005 0 0119 15v3h-3zM4.75 12.094A5.973 5.973 0 004 15v3H1v-3a3 3 0 013.75-2.906z"></path></svg>
                      </div>
                      <p className="text-sm text-slate-500 font-bold uppercase tracking-wider mb-1">Registered Voters</p>
                      <div className="flex items-baseline">
                          <p className="text-4xl font-extrabold text-slate-800">{totalRegistered}</p>
                          <span className="ml-2 text-sm font-medium text-green-600 bg-green-100 px-2 py-0.5 rounded-full">Active</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1 mt-4 rounded-full overflow-hidden">
                          <div className="bg-blue-500 h-full rounded-full" style={{ width: '100%' }}></div>
                      </div>
                  </div>

                  <div className="relative overflow-hidden bg-white p-6 rounded-2xl shadow-sm border border-slate-100 group hover:shadow-md transition-shadow">
                      <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                           <svg className="w-24 h-24 text-red-500" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd"></path></svg>
                      </div>
                      <p className="text-sm text-slate-500 font-bold uppercase tracking-wider mb-1">Rejected Voters</p>
                      <div className="flex items-baseline">
                          <p className="text-4xl font-extrabold text-slate-800">{totalRejected}</p>
                          <span className="ml-2 text-sm font-medium text-red-600 bg-red-100 px-2 py-0.5 rounded-full">Inactive</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1 mt-4 rounded-full overflow-hidden">
                          <div className="bg-red-500 h-full rounded-full" style={{ width: '100%' }}></div>
                      </div>
                  </div>

                  <div className="relative overflow-hidden bg-white p-6 rounded-2xl shadow-sm border border-slate-100 group hover:shadow-md transition-shadow">
                      <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                           <svg className="w-24 h-24 text-emerald-500" fill="currentColor" viewBox="0 0 20 20"><path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z"></path></svg>
                      </div>
                      <p className="text-sm text-slate-500 font-bold uppercase tracking-wider mb-1">Total Votes Cast</p>
                      <div className="flex items-baseline">
                          <p className="text-4xl font-extrabold text-slate-800">{totalVotes}</p>
                          <span className="ml-2 text-sm font-medium text-emerald-600 bg-emerald-100 px-2 py-0.5 rounded-full">Live</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1 mt-4 rounded-full overflow-hidden">
                          <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${totalRegistered > 0 ? (totalVotes / (totalRegistered * 3)) * 100 : 0}%` }}></div>
                      </div>
                  </div>

                  <div className="relative overflow-hidden bg-gradient-to-br from-purple-600 to-indigo-700 p-6 rounded-2xl shadow-lg text-white">
                      <div className="absolute top-0 right-0 p-4 opacity-20">
                           <svg className="w-24 h-24 text-white" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M3 3a1 1 0 000 2v8a2 2 0 002 2h2.586l-1.293 1.293a1 1 0 101.414 1.414L10 15.414l2.293 2.293a1 1 0 001.414-1.414L12.414 15H15a2 2 0 002-2V5a1 1 0 00-1-1H3zm6 9a1 1 0 100-2 1 1 0 000 2zM9.5 5h1a.5.5 0 01.5.5v1a.5.5 0 01-.5.5h-1a.5.5 0 01-.5-.5v-1a.5.5 0 01.5-.5zm0 4h1a.5.5 0 01.5.5v1a.5.5 0 01-.5.5h-1a.5.5 0 01-.5-.5v-1a.5.5 0 01.5-.5z" clipRule="evenodd"></path></svg>
                      </div>
                      <p className="text-sm text-purple-200 font-bold uppercase tracking-wider mb-1">Voter Turnout</p>
                      <div className="flex items-baseline">
                          <p className="text-4xl font-extrabold">{totalRegistered > 0 ? Math.round((distinctVotersCount / totalRegistered) * 100) : 0}%</p>
                      </div>
                      <p className="text-purple-200 text-xs mt-4">Engagement Rate ({distinctVotersCount} of {totalRegistered} voted)</p>
                  </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-end w-full sm:w-auto">
                  <Button onClick={generatePDFReport} className="bg-slate-800 hover:bg-slate-900 w-full sm:w-auto" isLoading={isGeneratingReport}>
                      <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                      Detailed Report (PDF)
                  </Button>
                  <Button variant="outline" onClick={exportExcelCSV} className="w-full sm:w-auto">
                      Export CSV
                  </Button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                      <h3 className="text-lg font-bold text-slate-800 mb-6 flex items-center">
                          <span className="w-2 h-6 bg-emerald-500 rounded mr-3"></span>
                          Election Results Trend
                      </h3>
                      <div className="h-80 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={results} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                                  <defs>
                                      <linearGradient id="colorVotes" x1="0" y1="0" x2="0" y2="1">
                                          <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                                          <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                                      </linearGradient>
                                  </defs>
                                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#64748B', fontSize: 12}} dy={10} />
                                  <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748B', fontSize: 12}} />
                                  <Tooltip content={<CustomTooltip />} />
                                  <Area type="monotone" dataKey="votes" stroke="#10B981" strokeWidth={3} fillOpacity={1} fill="url(#colorVotes)" animationDuration={1500} />
                              </AreaChart>
                          </ResponsiveContainer>
                      </div>
                  </div>

                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                      <h3 className="text-lg font-bold text-slate-800 mb-6 flex items-center">
                          <span className="w-2 h-6 bg-purple-500 rounded mr-3"></span>
                          Voter Demographics
                      </h3>
                      <div className="h-80 w-full flex items-center justify-center">
                           <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                  <Pie
                                      data={departmentStats}
                                      cx="50%"
                                      cy="50%"
                                      innerRadius={80}
                                      outerRadius={110}
                                      paddingAngle={5}
                                      dataKey="count"
                                  >
                                      {departmentStats.map((entry, index) => (
                                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                      ))}
                                  </Pie>
                                  <Tooltip />
                                  <Legend verticalAlign="bottom" height={36} iconType="circle" />
                              </PieChart>
                          </ResponsiveContainer>
                      </div>
                  </div>

                  <div className="lg:col-span-2 bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                      <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center">
                          <span className="w-2 h-6 bg-blue-500 rounded mr-3"></span>
                          Audit Trail & Live Activity
                      </h3>
                      <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 max-h-60 overflow-y-auto custom-scrollbar">
                          {logs.length === 0 ? (
                              <p className="text-slate-500 text-sm text-center py-4">No activity logs recorded yet.</p>
                          ) : (
                              <table className="min-w-full text-sm">
                                  <tbody>
                                      {logs.slice(0, 10).map((log, idx) => (
                                          <tr key={log.id} className="border-b border-slate-100 last:border-0 hover:bg-white transition-colors">
                                              <td className="py-3 px-2 text-slate-400 font-mono text-xs w-24">{new Date(log.timestamp).toLocaleTimeString()}</td>
                                              <td className="py-3 px-2">
                                                  <span className={`px-2 py-1 rounded text-xs font-bold ${
                                                      log.actorRole === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'
                                                  }`}>
                                                      {log.actorRole.toUpperCase()}
                                                  </span>
                                              </td>
                                              <td className="py-3 px-2 font-medium text-slate-700">{log.actionType}</td>
                                              <td className="py-3 px-2 text-slate-500 truncate max-w-xs">{log.details}</td>
                                          </tr>
                                      ))}
                                  </tbody>
                              </table>
                          )}
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* ELECTIONS MANAGEMENT TAB */}
      {activeTab === 'elections' && (
        <div className="space-y-6 animate-fade-in-up">
          {/* Header & Main Action */}
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                  <VoteIcon className="w-5 h-5" />
                </span>
                <h2 className="text-xl font-bold text-slate-900">Elections Management</h2>
              </div>
              <p className="text-slate-500 text-sm mt-1">
                Configure and orchestrate multi-session elections, enforce departmental voter eligibility, schedule polling windows, and launch the 5-step Election Wizard.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchElections()}
                className="flex items-center gap-1.5 text-slate-600 hover:text-slate-900"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Refresh</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleOpenWizard(null)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-2 py-2 px-4 rounded-xl shadow-sm"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Create New Election</span>
              </Button>
            </div>
          </div>

          {/* Quick Stats Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Elections</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{elections.length}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Across all sessions</p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
                <Layers className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-emerald-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Active / Live</p>
                <p className="text-2xl font-bold text-emerald-700 mt-1">{elections.filter(e => e.status === 'live').length}</p>
                <p className="text-[11px] text-emerald-600 mt-0.5">Currently accepting votes</p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <VoteIcon className="w-6 h-6 animate-pulse" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-blue-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Scheduled</p>
                <p className="text-2xl font-bold text-blue-700 mt-1">{elections.filter(e => e.status === 'scheduled').length}</p>
                <p className="text-[11px] text-blue-500 mt-0.5">Awaiting start window</p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Calendar className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Draft & Archived</p>
                <p className="text-2xl font-bold text-slate-700 mt-1">{elections.filter(e => e.status === 'draft' || e.status === 'archived').length}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Staging & historical records</p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <Archive className="w-6 h-6" />
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { key: 'all', label: 'All', count: elections.length },
                { key: 'live', label: 'Live', count: elections.filter(e => e.status === 'live').length },
                { key: 'scheduled', label: 'Scheduled', count: elections.filter(e => e.status === 'scheduled').length },
                { key: 'draft', label: 'Draft', count: elections.filter(e => e.status === 'draft').length },
                { key: 'closed', label: 'Closed', count: elections.filter(e => e.status === 'closed').length },
                { key: 'archived', label: 'Archived', count: elections.filter(e => e.status === 'archived').length }
              ].map(f => (
                <button
                  key={f.key}
                  onClick={() => setElectionFilterStatus(f.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    electionFilterStatus === f.key
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    electionFilterStatus === f.key ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {f.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="relative min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={electionSearchQuery}
                onChange={(e) => setElectionSearchQuery(e.target.value)}
                placeholder="Search by title, session, or dept..."
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
              />
              {electionSearchQuery && (
                <button
                  onClick={() => setElectionSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {/* Elections List */}
          {(() => {
            const filteredElections = elections.filter((el) => {
              const matchesStatus = electionFilterStatus === 'all' || el.status === electionFilterStatus;
              const q = electionSearchQuery.trim().toLowerCase();
              const sessionLabel = (el.academicSession || el.session || '').toLowerCase();
              const matchesSearch = !q ||
                el.title.toLowerCase().includes(q) ||
                sessionLabel.includes(q) ||
                (el.description && el.description.toLowerCase().includes(q)) ||
                (el.eligibleDepartments && el.eligibleDepartments.some(d => d.toLowerCase().includes(q)));
              return matchesStatus && matchesSearch;
            });

            if (filteredElections.length === 0) {
              return (
                <div className="bg-white p-12 rounded-2xl shadow-sm border border-slate-100 text-center">
                  <div className="w-16 h-16 mx-auto rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-4">
                    <VoteIcon className="w-8 h-8" />
                  </div>
                  <h3 className="text-base font-bold text-slate-800">No Elections Found</h3>
                  <p className="text-slate-500 text-xs mt-1 max-w-sm mx-auto">
                    {electionSearchQuery || electionFilterStatus !== 'all'
                      ? "No elections match your current filter and search query."
                      : "No elections have been registered yet in the system."}
                  </p>
                  <div className="mt-5 flex items-center justify-center gap-3">
                    {(electionSearchQuery || electionFilterStatus !== 'all') && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => { setElectionFilterStatus('all'); setElectionSearchQuery(''); }}
                        className="text-xs"
                      >
                        Reset Filters
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleOpenWizard(null)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-xs flex items-center gap-1.5"
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>Create New Election</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleRestoreBaselineElection}
                      className="text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                    >
                      Restore 2024/2025 Baseline Election
                    </Button>
                  </div>
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 gap-5">
                {filteredElections.map((el) => {
                  const isCurrentScope = el.id === selectedElectionId;
                  const isBaseline = el.id === DEFAULT_ELECTION_ID;

                  return (
                    <div
                      key={el.id}
                      className={`bg-white rounded-2xl p-6 transition-all border ${
                        isCurrentScope
                          ? 'border-emerald-500 shadow-md ring-2 ring-emerald-100/80'
                          : 'border-slate-200/80 shadow-sm hover:border-slate-300 hover:shadow'
                      }`}
                    >
                      {/* Top Badges & Meta */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                            el.status === 'live' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            el.status === 'scheduled' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                            el.status === 'closed' ? 'bg-slate-100 text-slate-700 border border-slate-200' :
                            el.status === 'archived' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                            'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}>
                            {el.status === 'live' && <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>}
                            {el.status === 'scheduled' && <Clock className="w-3.5 h-3.5" />}
                            <span>{el.status.toUpperCase()}</span>
                          </span>

                          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                            Session: <strong className="text-slate-900">{el.academicSession || el.session}</strong>
                          </span>

                          {isCurrentScope && (
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Active Dashboard Scope</span>
                            </span>
                          )}

                          {isBaseline && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Baseline NACOS Record
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-slate-400 font-mono">
                          ID: <span className="text-slate-600 font-semibold">{el.id}</span>
                        </div>
                      </div>

                      {/* Main Title & Description */}
                      <div className="mt-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <h3 className="text-lg sm:text-xl font-bold text-slate-900">{el.title}</h3>
                            <p className="text-slate-500 text-xs sm:text-sm mt-1 leading-relaxed">
                              {el.description || 'No description provided.'}
                            </p>
                          </div>
                        </div>

                        {/* Config Details Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5 bg-slate-50/80 p-4 rounded-xl border border-slate-100 text-xs">
                          <div>
                            <span className="text-slate-400 font-semibold block uppercase tracking-wider text-[10px]">Polling Dates</span>
                            <div className="flex items-center gap-1.5 text-slate-700 font-medium mt-1">
                              <Calendar className="w-3.5 h-3.5 text-slate-400" />
                              <span>{el.startDate} → {el.endDate}</span>
                            </div>
                          </div>

                          <div>
                            <span className="text-slate-400 font-semibold block uppercase tracking-wider text-[10px]">Eligible Levels</span>
                            <p className="text-slate-700 font-medium mt-1 truncate">
                              {el.eligibleLevels?.join(', ') || 'All Levels'}
                            </p>
                          </div>

                          <div>
                            <span className="text-slate-400 font-semibold block uppercase tracking-wider text-[10px]">Eligible Departments</span>
                            <p className="text-slate-700 font-medium mt-1 truncate">
                              {el.eligibleDepartments?.join(', ') || 'All Departments'}
                            </p>
                          </div>

                          <div>
                            <span className="text-slate-400 font-semibold block uppercase tracking-wider text-[10px]">Aspirants & Fee</span>
                            <p className="text-slate-700 font-medium mt-1">
                              {el.aspirantRegistrationOpen ? 'Registration Open' : 'Registration Closed'}
                              {' • '}
                              {el.aspirantFeeRequired ? 'Fee Required' : 'Free Entry'}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Card Action Controls */}
                      <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                          {!isCurrentScope ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleSwitchElection(el.id)}
                              className="text-emerald-700 border-emerald-300 hover:bg-emerald-50 text-xs font-semibold py-1.5"
                            >
                              <VoteIcon className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                              <span>Scope Dashboard to This Election</span>
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              <span>Dashboard Scoped Here</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Quick Lifecycle Status Action */}
                          {(el.status === 'draft' || el.status === 'scheduled') && (
                            <button
                              onClick={() => {
                                if (confirm(`Publish and activate "${el.title}" as LIVE?\n\nThis will open voting for eligible students and automatically close any previously live election.`)) {
                                  handleStatusChange(el.id, 'live');
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 shadow-sm transition-colors"
                              title="Go live with this election"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Go Live</span>
                            </button>
                          )}

                          {el.status === 'live' && (
                            <button
                              onClick={() => {
                                if (confirm(`Close voting for "${el.title}"?\n\nStudents will no longer be able to cast votes in this election.`)) {
                                  handleStatusChange(el.id, 'closed');
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1 shadow-sm transition-colors"
                              title="Close active voting"
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>Close Voting</span>
                            </button>
                          )}

                          {el.status === 'closed' && (
                            <button
                              onClick={() => handleArchiveElection(el.id)}
                              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 flex items-center gap-1 transition-colors"
                              title="Archive election for read-only audit"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>Archive</span>
                            </button>
                          )}

                          {/* Quick Status Dropdown */}
                          <select
                            value={el.status}
                            onChange={(e) => handleStatusChange(el.id, e.target.value as ElectionStatus)}
                            className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-slate-300 outline-none cursor-pointer focus:ring-2 focus:ring-emerald-500"
                            title="Change Election Status"
                          >
                            <option value="draft">Status: Draft</option>
                            <option value="scheduled">Status: Scheduled</option>
                            <option value="live">Status: Live</option>
                            <option value="closed">Status: Closed</option>
                            <option value="archived">Status: Archived</option>
                          </select>

                          {/* Wizard / Edit Button */}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenWizard(el)}
                            className="text-xs font-semibold py-1.5 flex items-center gap-1 text-slate-700 hover:bg-slate-100"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit in Wizard</span>
                          </Button>

                          {/* Duplicate Setup Button */}
                          <button
                            onClick={() => handleDuplicateElection(el)}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                            title="Duplicate Election setup & positions"
                          >
                            <Copy className="w-4 h-4" />
                          </button>

                          {/* Delete Button (Guarded) */}
                          {!isBaseline && (
                            <button
                              onClick={() => handleDeleteElection(el.id)}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Delete election (only if 0 votes exist)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* PENDING USERS TAB */}
      {activeTab === 'pending' && (
        <div className="bg-white shadow overflow-hidden sm:rounded-md animate-fade-in-up">
          {pendingUsers.length === 0 ? (
             <div className="p-8 text-center text-gray-500">No pending registrations.</div>
          ) : (
          <ul className="divide-y divide-gray-200">
            {pendingUsers.map((user) => (
              <li key={user.id} className="p-4 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center">
                    <div className="flex-shrink-0 h-14 w-14 sm:h-16 sm:w-16 bg-gray-100 rounded-lg overflow-hidden border border-gray-200 cursor-pointer group relative" onClick={() => setVerifyingUser(user)}>
                        {user.idCardUrl ? <img src={user.idCardUrl} className="h-full w-full object-cover" /> : <div className="h-full w-full flex items-center justify-center text-xs">No ID</div>}
                        <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-20 transition-all flex items-center justify-center text-transparent group-hover:text-white text-xs font-bold">View</div>
                    </div>
                    <div className="ml-3 sm:ml-4 overflow-hidden">
                      <p className="text-base sm:text-lg font-medium text-emerald-600 truncate">{user.fullName}</p>
                      <p className="text-xs sm:text-sm text-gray-500 truncate">Matric: {user.matricNo} • {user.department}</p>
                      <p className="text-[11px] sm:text-xs text-gray-400">Registered: {new Date(user.createdAt).toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="flex w-full sm:w-auto">
                    <Button size="sm" variant="primary" onClick={() => setVerifyingUser(user)} disabled={processingId === user.id} isLoading={processingId === user.id} className="w-full sm:w-auto">Review Application</Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          )}
        </div>
      )}

      {/* ASPIRANTS TAB */}
      {activeTab === 'aspirants' && (
        <div className="bg-white shadow overflow-hidden sm:rounded-md animate-fade-in-up">
          {aspirants.length === 0 ? (
             <div className="p-8 text-center text-gray-500">No aspirants registered yet.</div>
          ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Aspirant</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Position</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Payment</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {aspirants.map((asp) => (
                  <tr key={asp.id}>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-10 w-10">
                          <img className="h-10 w-10 rounded-full object-cover" src={asp.passportUrl} alt="" />
                        </div>
                        <div className="ml-4">
                          <div className="text-sm font-medium text-gray-900">{asp.fullName}</div>
                          <div className="text-sm text-gray-500">{asp.matricNo}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{asp.position}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                        asp.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' : 
                        asp.paymentStatus === 'pending' ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'
                      }`}>
                        {asp.paymentStatus.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                         <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                        asp.status === 'approved' ? 'bg-blue-100 text-blue-800' : 
                        asp.status === 'rejected' ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-800'
                      }`}>
                        {asp.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                      <Button size="sm" onClick={() => setReviewingAspirant(asp)}>Review</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </div>
      )}

      {/* RESULTS TAB */}
      {activeTab === 'results' && (
        <div className="space-y-6 animate-fade-in-up">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-xl shadow-sm border border-slate-100">
            <div>
              <h3 className="text-lg font-bold text-slate-800">Live Election Results & Tally</h3>
              <p className="text-sm text-slate-500">Real-time vote distribution across all contested positions.</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full sm:w-auto">
              <Button onClick={generatePDFReport} className="bg-emerald-700 hover:bg-emerald-800 text-white w-full sm:w-auto" isLoading={isGeneratingReport}>
                <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                Download Winners Report (PDF)
              </Button>
              <Button variant="outline" onClick={exportExcelCSV} className="w-full sm:w-auto">
                Export CSV
              </Button>
            </div>
          </div>

          <div className="bg-white shadow sm:rounded-lg overflow-hidden border border-slate-100">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Position</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Candidate</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Vote Count</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Percentage</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {results.map((row, idx) => {
                      const samePos = results.filter(r => r.position === row.position);
                      const totalForPos = samePos.reduce((acc, curr) => acc + curr.votes, 0);
                      const percent = totalForPos > 0 ? ((row.votes / totalForPos) * 100).toFixed(1) : '0.0';
                      const maxVotes = Math.max(...samePos.map(r => r.votes));
                      const isSingle = samePos.length === 1;
                      const isWinner = (isSingle && row.votes >= 0) || (row.votes === maxVotes && maxVotes > 0);
                      
                      return (
                        <tr key={idx} className={isWinner ? "bg-emerald-50/40" : ""}>
                            <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-900">{row.position}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700 font-medium">{row.name}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 font-mono font-bold">{row.votes}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                <div className="flex items-center">
                                    <span className="mr-2 w-12 text-right">{percent}%</span>
                                    <div className="w-24 bg-gray-200 rounded-full h-2.5">
                                        <div className="bg-emerald-600 h-2.5 rounded-full" style={{ width: `${percent}%` }}></div>
                                    </div>
                                </div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm">
                              {isSingle ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  👑 Winner (Unopposed)
                                </span>
                              ) : isWinner ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  👑 Leading / Winner
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600">
                                  Contestant
                                </span>
                              )}
                            </td>
                        </tr>
                      );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CANDIDATES TAB */}
      {activeTab === 'candidates' && (
        <div className="space-y-6 animate-fade-in-up">
           <div className="flex justify-end">
             <Button onClick={openAddCandidate}>+ Add New Candidate</Button>
           </div>

           {candidatesLoading && candidates.length === 0 ? (
             <div className="p-12 text-center">
               <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600 mb-3"></div>
               <p className="text-gray-600 font-medium">Loading candidates...</p>
             </div>
           ) : (
             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {candidates.map(candidate => (
                   <div key={candidate.id} className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden flex flex-col">
                      <div className="h-48 overflow-hidden bg-gray-100 relative">
                          {candidate.photoUrl ? (
                              <img src={candidate.photoUrl} className="w-full h-full object-cover" />
                          ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-400">No Photo</div>
                          )}
                          <div className="absolute top-2 right-2 flex space-x-1">
                               <button onClick={() => openEditCandidate(candidate)} className="bg-white p-1 rounded-full shadow hover:bg-gray-50">✏️</button>
                               <button onClick={() => handleDeleteCandidate(candidate.id)} className="bg-white p-1 rounded-full shadow hover:bg-gray-50 text-red-500">🗑️</button>
                          </div>
                      </div>
                      <div className="p-4 flex-1 flex flex-col">
                          <h3 className="text-lg font-bold text-gray-900">{candidate.name}</h3>
                          <p className="text-sm text-emerald-600 font-medium">{candidate.position}</p>
                          <p className="text-xs text-gray-500 mt-1">{candidate.department} • {candidate.matricNo}</p>
                          <div className="mt-3 flex-1">
                               <p className="text-sm text-gray-600 line-clamp-3 italic">"{candidate.manifesto}"</p>
                          </div>
                      </div>
                   </div>
                ))}
             </div>
           )}
        </div>
      )}

      {/* POSITIONS TAB */}
      {activeTab === 'positions' && (
         <div className="grid md:grid-cols-3 gap-8 animate-fade-in-up">
             <div className="md:col-span-1">
                 <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
                     <h3 className="text-lg font-bold mb-4">Add Position</h3>
                     <form onSubmit={handleAddPosition} className="space-y-4">
                         <div>
                             <label className="block text-sm font-medium text-gray-700">Position Name</label>
                             <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={newPosition.name} onChange={e => setNewPosition({...newPosition, name: e.target.value})} required />
                         </div>
                         <div>
                             <label className="block text-sm font-medium text-gray-700">Form Price (₦)</label>
                             <input type="number" className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={newPosition.price} onChange={e => setNewPosition({...newPosition, price: e.target.value})} required />
                         </div>
                         <div>
                             <label className="block text-sm font-medium text-gray-700">Eligible Level</label>
                             <select className="mt-1 block w-full border border-gray-300 rounded px-3 py-2 bg-white" value={newPosition.level} onChange={e => setNewPosition({...newPosition, level: e.target.value})}>
                                 <option value="All">All Levels</option>
                                 <option value="ND I">ND I</option>
                                 <option value="ND II">ND II</option>
                                 <option value="HND I">HND I</option>
                                 <option value="HND II">HND II</option>
                             </select>
                         </div>
                         <Button type="submit" className="w-full">Create Position</Button>
                     </form>
                 </div>
             </div>
             <div className="md:col-span-2">
                 <div className="bg-white shadow overflow-hidden sm:rounded-lg">
                     <ul className="divide-y divide-gray-200">
                         {positions.map((pos, idx) => (
                             <li key={idx} className="px-6 py-4 flex items-center justify-between">
                                 <div>
                                     <p className="text-sm font-bold text-gray-900">{pos.name}</p>
                                     <p className="text-xs text-gray-500">Price: ₦{pos.price} • Level: {pos.eligibleLevel}</p>
                                 </div>
                                 <button onClick={() => handleRemovePosition(pos.name)} className="text-red-600 hover:text-red-900 text-sm">Remove</button>
                             </li>
                         ))}
                     </ul>
                 </div>
             </div>
         </div>
      )}

      {/* DEPARTMENTS TAB */}
      {activeTab === 'departments' && (
         <div className="grid md:grid-cols-3 gap-8 animate-fade-in-up">
             <div className="md:col-span-1">
                 <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
                     <h3 className="text-lg font-bold mb-4">Add Department</h3>
                     <form onSubmit={handleAddDepartment} className="space-y-4">
                         <div>
                             <label className="block text-sm font-medium text-gray-700">Department Name</label>
                             <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={newDepartment} onChange={e => setNewDepartment(e.target.value)} required />
                         </div>
                         <Button type="submit" className="w-full">Add Department</Button>
                     </form>
                 </div>
             </div>
             <div className="md:col-span-2">
                 <div className="bg-white shadow overflow-hidden sm:rounded-lg">
                     <ul className="divide-y divide-gray-200">
                         {departments.map((dept, idx) => (
                             <li key={idx} className="px-6 py-4 flex items-center justify-between">
                                 <span className="text-sm font-medium text-gray-900">{dept}</span>
                                 <button onClick={() => handleRemoveDepartment(dept)} className="text-red-600 hover:text-red-900 text-sm">Remove</button>
                             </li>
                         ))}
                     </ul>
                 </div>
             </div>
         </div>
      )}

      {/* AUDIT TAB */}
      {activeTab === 'audit' && (
         <div className="bg-white shadow overflow-hidden sm:rounded-lg animate-fade-in-up">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                      <tr>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Timestamp</th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actor</th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Action</th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Details</th>
                      </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                      {logs.map(log => (
                          <tr key={log.id}>
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{new Date(log.timestamp).toLocaleString()}</td>
                              <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 capitalize">{log.actorRole} ({log.actorId.slice(0,5)})</td>
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{log.actionType}</td>
                              <td className="px-6 py-4 text-sm text-gray-500">{log.details}</td>
                          </tr>
                      ))}
                  </tbody>
              </table>
            </div>
         </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
         <div className="max-w-2xl mx-auto bg-white p-4 sm:p-8 rounded-lg shadow-sm border border-gray-200 animate-fade-in-up">
             <h3 className="text-xl font-bold mb-6">Election Configuration</h3>
             <form onSubmit={handleSaveSettings} className="space-y-6">
                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                     <div>
                         <label className="block text-sm font-medium text-gray-700">Start Date</label>
                         <DatePicker
                             selected={settings.startDate ? new Date(settings.startDate) : null}
                             onChange={(date: Date | null) => setSettings({...settings, startDate: date ? date.toISOString() : ''})}
                             showTimeSelect
                             dateFormat="Pp"
                             className="mt-1 block w-full border border-gray-300 rounded px-3 py-2"
                             placeholderText="Select start date"
                             required
                         />
                     </div>
                     <div>
                         <label className="block text-sm font-medium text-gray-700">End Date</label>
                         <DatePicker
                             selected={settings.endDate ? new Date(settings.endDate) : null}
                             onChange={(date: Date | null) => setSettings({...settings, endDate: date ? date.toISOString() : ''})}
                             showTimeSelect
                             dateFormat="Pp"
                             className="mt-1 block w-full border border-gray-300 rounded px-3 py-2"
                             placeholderText="Select end date"
                             required
                         />
                     </div>
                 </div>
                 
                 <div className="flex items-center justify-between p-4 bg-gray-50 rounded border border-gray-200">
                     <div>
                         <h4 className="font-bold text-gray-900">Voting Status</h4>
                         <p className="text-sm text-gray-500">Enable or disable voting globally.</p>
                     </div>
                     <label className="relative inline-flex items-center cursor-pointer">
                         <input type="checkbox" className="sr-only peer" checked={settings.isVotingEnabled} onChange={e => setSettings({...settings, isVotingEnabled: e.target.checked})} />
                         <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-emerald-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                     </label>
                 </div>

                 <Button type="submit" isLoading={loading} className="w-full sm:w-auto">Save Settings</Button>
             </form>
         </div>
      )}

      
      {/* EXECUTIVES TAB */}
      {activeTab === 'executives' && (
        <div className="space-y-6 animate-fade-in-up">
           <div className="flex justify-end">
             <Button onClick={openAddExecutive}>+ Add New Executive</Button>
           </div>
           
           <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {executives.map(exec => (
                 <div key={exec.id} className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden flex flex-col">
                    <div className="h-48 overflow-hidden bg-gray-100 relative">
                        {exec.profileImage ? (
                            <img src={exec.profileImage} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-gray-400">No Photo</div>
                        )}
                        <div className="absolute top-2 right-2 flex space-x-1">
                             <button onClick={() => openEditExecutive(exec)} className="bg-white p-1 rounded-full shadow hover:bg-gray-50">✏️</button>
                             <button onClick={() => handleDeleteExecutive(exec.id)} className="bg-white p-1 rounded-full shadow hover:bg-gray-50 text-red-500">🗑️</button>
                        </div>
                    </div>
                    <div className="p-4 flex-1 flex flex-col">
                        <div className="flex justify-between items-start">
                             <h3 className="text-lg font-bold text-gray-900">{exec.fullName}</h3>
                             <span className={`text-[10px] uppercase font-bold px-2 py-1 rounded-full ${exec.status === ExecutiveStatus.ACTIVE ? 'bg-green-100 text-green-700' : exec.status === ExecutiveStatus.OUTGOING ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-700'}`}>
                                 {exec.status}
                             </span>
                        </div>
                        <p className="text-sm text-emerald-600 font-medium">{exec.position}</p>
                        <p className="text-xs text-gray-500 mt-1">{exec.session}</p>
                    </div>
                 </div>
              ))}
           </div>
        </div>
      )}
      
      {/* EXECUTIVE MODAL */}
      {isExecutiveModalOpen && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-gray-500 bg-opacity-75 flex items-center justify-center p-3 sm:p-4">
              <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full p-4 sm:p-6 max-h-[90vh] overflow-y-auto">
                  <h3 className="text-lg font-bold mb-4">{executiveForm.id ? 'Edit Executive' : 'Add New Executive'}</h3>
                  <form onSubmit={handleSaveExecutive} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Full Name</label>
                              <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.fullName || ''} onChange={e => setExecutiveForm({...executiveForm, fullName: e.target.value})} required />
                          </div>
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Position</label>
                              <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.position || ''} onChange={e => setExecutiveForm({...executiveForm, position: e.target.value})} required />
                          </div>
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Session (e.g. 2025/2026 Admin)</label>
                              <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.session || ''} onChange={e => setExecutiveForm({...executiveForm, session: e.target.value})} required />
                          </div>
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Status</label>
                              <select className="mt-1 block w-full border border-gray-300 rounded px-3 py-2 bg-white" value={executiveForm.status || ExecutiveStatus.OUTGOING} onChange={e => setExecutiveForm({...executiveForm, status: e.target.value as ExecutiveStatus})}>
                                  <option value={ExecutiveStatus.ACTIVE}>{ExecutiveStatus.ACTIVE}</option>
                                  <option value={ExecutiveStatus.OUTGOING}>{ExecutiveStatus.OUTGOING}</option>
                                  <option value={ExecutiveStatus.ARCHIVED}>{ExecutiveStatus.ARCHIVED}</option>
                              </select>
                          </div>
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Start Date</label>
                              <input type="date" className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.startDate || ''} onChange={e => setExecutiveForm({...executiveForm, startDate: e.target.value})} required />
                          </div>
                          <div>
                              <label className="block text-sm font-medium text-gray-700">End Date</label>
                              <input type="date" className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.endDate || ''} onChange={e => setExecutiveForm({...executiveForm, endDate: e.target.value})} required />
                          </div>
                      </div>
                      
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Biography</label>
                          <textarea rows={3} className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.biography || ''} onChange={e => setExecutiveForm({...executiveForm, biography: e.target.value})} required />
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Key Achievements</label>
                          <textarea rows={2} className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.achievements || ''} onChange={e => setExecutiveForm({...executiveForm, achievements: e.target.value})} required />
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Appreciation Message</label>
                          <textarea rows={2} className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.appreciationMessage || ''} onChange={e => setExecutiveForm({...executiveForm, appreciationMessage: e.target.value})} required />
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Personal Quote</label>
                          <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={executiveForm.quote || ''} onChange={e => setExecutiveForm({...executiveForm, quote: e.target.value})} required />
                      </div>

                      <div>
                          <label className="block text-sm font-medium text-gray-700">Photo</label>
                          <input type="file" className="mt-1 block w-full text-xs sm:text-sm text-gray-500 file:mr-2 sm:file:mr-4 file:py-2 file:px-3 sm:file:px-4 file:rounded file:border-0 file:text-xs sm:file:text-sm file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100" accept="image/*" onChange={handleExecutivePhotoFileChange} />
                          {executivePhotoPreview && <img src={executivePhotoPreview} className="mt-2 h-20 w-20 object-cover rounded" />}
                      </div>
                      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-3 border-t border-gray-100">
                          <Button type="button" variant="outline" onClick={() => setIsExecutiveModalOpen(false)} className="w-full sm:w-auto">Cancel</Button>
                          <Button type="submit" isLoading={loading} className="w-full sm:w-auto">Save</Button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {/* CANDIDATE MODAL */}
      {isCandidateModalOpen && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-gray-500 bg-opacity-75 flex items-center justify-center p-3 sm:p-4">
              <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-4 sm:p-6 max-h-[90vh] overflow-y-auto">
                  <h3 className="text-lg font-bold mb-4">{isEditingCandidate ? 'Edit Candidate' : 'Add New Candidate'}</h3>
                  <form onSubmit={handleSaveCandidate} className="space-y-4">
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Full Name</label>
                          <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={candidateForm.name || ''} onChange={e => setCandidateForm({...candidateForm, name: e.target.value})} required />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Matric No</label>
                              <input className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={candidateForm.matricNo || ''} onChange={e => setCandidateForm({...candidateForm, matricNo: e.target.value})} required />
                          </div>
                          <div>
                              <label className="block text-sm font-medium text-gray-700">Department</label>
                              <select className="mt-1 block w-full border border-gray-300 rounded px-3 py-2 bg-white" value={candidateForm.department} onChange={e => setCandidateForm({...candidateForm, department: e.target.value})}>
                                  {departments.map(d => <option key={d} value={d}>{d}</option>)}
                              </select>
                          </div>
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Position</label>
                          <select className="mt-1 block w-full border border-gray-300 rounded px-3 py-2 bg-white" value={candidateForm.position} onChange={e => setCandidateForm({...candidateForm, position: e.target.value})}>
                              {positions.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
                          </select>
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Manifesto</label>
                          <textarea rows={3} className="mt-1 block w-full border border-gray-300 rounded px-3 py-2" value={candidateForm.manifesto || ''} onChange={e => setCandidateForm({...candidateForm, manifesto: e.target.value})} required />
                      </div>
                      <div>
                          <label className="block text-sm font-medium text-gray-700">Photo</label>
                          <input type="file" className="mt-1 block w-full text-xs sm:text-sm text-gray-500 file:mr-2 sm:file:mr-4 file:py-2 file:px-3 sm:file:px-4 file:rounded file:border-0 file:text-xs sm:file:text-sm file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100" accept="image/*" onChange={handlePhotoFileChange} />
                          {candidatePhotoPreview && <img src={candidatePhotoPreview} className="mt-2 h-20 w-20 object-cover rounded" />}
                      </div>
                      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-3 border-t border-gray-100">
                          <Button type="button" variant="outline" onClick={() => setIsCandidateModalOpen(false)} className="w-full sm:w-auto">Cancel</Button>
                          <Button type="submit" isLoading={loading} className="w-full sm:w-auto">Save</Button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {/* VERIFY USER MODAL */}
      {verifyingUser && (
        <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true">
            <div className="flex items-center justify-center min-h-screen p-3 sm:p-4 text-center">
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity" onClick={() => setVerifyingUser(null)}></div>
                <div className="inline-block bg-white rounded-xl text-left overflow-hidden shadow-xl transform transition-all max-w-2xl w-full max-h-[90vh] flex flex-col z-10">
                    <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 overflow-y-auto">
                        <h3 className="text-lg leading-6 font-bold text-gray-900 mb-4">Verify Student Registration</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                            <div>
                                <label className="block text-xs sm:text-sm font-bold text-gray-700 mb-2">Student ID Card</label>
                                <div className="border rounded-lg overflow-hidden bg-gray-100 h-48 sm:h-64 flex items-center justify-center">
                                    {verifyingUser.idCardUrl ? (
                                        <img src={verifyingUser.idCardUrl} alt="ID Card" className="max-h-full max-w-full object-contain" />
                                    ) : (
                                        <span className="text-gray-400 text-xs sm:text-sm">No Image</span>
                                    )}
                                </div>
                            </div>
                            <div className="space-y-3 sm:space-y-4">
                                <div>
                                    <label className="block text-xs text-gray-500 uppercase">Full Name</label>
                                    <p className="text-base sm:text-lg font-bold">{verifyingUser.fullName}</p>
                                </div>
                                <div>
                                    <label className="block text-xs text-gray-500 uppercase">Matric No</label>
                                    <p className="text-base sm:text-lg font-mono bg-gray-50 inline-block px-2 rounded">{verifyingUser.matricNo}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="bg-gray-50 px-4 py-3 sm:px-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-gray-100">
                        <Button variant="outline" className="w-full sm:w-auto" onClick={() => setVerifyingUser(null)}>Cancel</Button>
                        <Button variant="danger" className="w-full sm:w-auto" onClick={() => handleApproval(verifyingUser.id, false)} disabled={processingId === verifyingUser.id}>Reject</Button>
                        <Button className="w-full sm:w-auto" onClick={() => handleApproval(verifyingUser.id, true)} disabled={processingId === verifyingUser.id} isLoading={processingId === verifyingUser.id}>Approve</Button>
                    </div>
                </div>
            </div>
        </div>
      )}

      {/* 5-STEP ELECTION WIZARD MODAL */}
      <ElectionWizard
        isOpen={isWizardOpen}
        onClose={() => { setIsWizardOpen(false); setWizardElection(null); }}
        onSave={handleSaveWizardElection}
        initialElection={wizardElection}
        departments={departments}
        existingPositions={positions}
        adminId={currentAdminId}
      />

      {/* REVIEW ASPIRANT MODAL */}
      {reviewingAspirant && (
        <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true">
            <div className="flex items-center justify-center min-h-screen p-3 sm:p-4 text-center">
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity" onClick={() => setReviewingAspirant(null)}></div>
                <div className="inline-block bg-white rounded-xl text-left overflow-hidden shadow-xl transform transition-all max-w-3xl w-full max-h-[90vh] flex flex-col z-10">
                    <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 overflow-y-auto">
                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 mb-4 sm:mb-6 border-b pb-4">
                            <h3 className="text-lg sm:text-xl font-bold text-gray-900">Review Aspirant Application</h3>
                             <span className={`px-2 py-1 rounded text-xs font-bold self-start sm:self-auto ${reviewingAspirant.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>Payment: {reviewingAspirant.paymentStatus.toUpperCase()}</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                            <div className="space-y-4">
                                <div className="bg-gray-50 p-3 sm:p-4 rounded border border-gray-200">
                                    <p className="font-bold text-gray-900">{reviewingAspirant.fullName}</p>
                                    <p className="text-sm text-emerald-600 font-medium">{reviewingAspirant.position}</p>
                                </div>
                                {reviewingAspirant.paymentReceiptUrl && (
                                    <div>
                                        <h4 className="text-xs sm:text-sm font-bold text-gray-700 mb-2">Payment Receipt</h4>
                                        <div className="border rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center max-h-48 sm:max-h-56">
                                            <img src={reviewingAspirant.paymentReceiptUrl} alt="Payment Receipt" className="max-w-full max-h-48 sm:max-h-56 object-contain" />
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="space-y-4">
                                <h4 className="text-xs sm:text-sm font-bold text-gray-700 mb-2">Passport Photo</h4>
                                <div className="h-40 sm:h-48 bg-gray-100 rounded border flex items-center justify-center overflow-hidden">
                                    <img src={reviewingAspirant.passportUrl} className="h-full w-full object-cover" />
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="bg-gray-50 px-4 py-3 sm:px-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-gray-100">
                        <Button variant="outline" className="w-full sm:w-auto" onClick={() => setReviewingAspirant(null)}>Close</Button>
                        <Button variant="danger" className="w-full sm:w-auto" onClick={() => handleAspirantApproval(reviewingAspirant.id, false)} disabled={processingId === reviewingAspirant.id}>Reject Application</Button>
                        {reviewingAspirant.paymentStatus !== PaymentStatus.PAID ? (
                             <Button className="w-full sm:w-auto bg-yellow-600 hover:bg-yellow-700" onClick={() => handleVerifyPayment(reviewingAspirant.id)} disabled={processingId === reviewingAspirant.id} isLoading={processingId === reviewingAspirant.id}>Verify Payment First</Button>
                        ) : (
                             <Button className="w-full sm:w-auto" onClick={() => handleAspirantApproval(reviewingAspirant.id, true)} disabled={processingId === reviewingAspirant.id} isLoading={processingId === reviewingAspirant.id}>Approve & Promote</Button>
                        )}
                    </div>
                </div>
            </div>
        </div>
      )}
    </div>
  );
};
