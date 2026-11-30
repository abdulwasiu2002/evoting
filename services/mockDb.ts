import { 
  User, Candidate, Vote, AuditLog, UserRole, ApprovalStatus, Position, 
  ElectionSettings, Aspirant, PaymentStatus, OutgoingExecutive, ExecutiveStatus,
  Election, ElectionStatus, DEFAULT_ELECTION, DEFAULT_ELECTION_ID 
} from '../types';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { isAspirantRegistrationAvailable } from './aspirantRegistration';
import { getStudentElectionVotes } from './voteState';
import { updatePasswordWithAuth } from './passwordRecovery';

// --- CONFIGURATION ---
const USE_MOCK_DB = !isSupabaseConfigured(); 

// Constants for LocalStorage keys (Mock Mode)
const ELECTIONS_KEY = 'univote_elections';
const USERS_KEY = 'univote_users';
const CANDIDATES_KEY = 'univote_candidates';
const VOTES_KEY = 'univote_votes';
const AUDIT_KEY = 'univote_audit';
const POSITIONS_KEY = 'univote_positions';
const DEPARTMENTS_KEY = 'univote_departments';
const SETTINGS_KEY = 'univote_settings';
const ASPIRANTS_KEY = 'univote_aspirants';
const EXECUTIVES_KEY = 'univote_executives';

// Initial Seed Data (Mock Mode)
const seedAdmin: User = {
  id: 'admin-1',
  fullName: 'NACOS Administrator',
  matricNo: 'admin',
  department: 'Computer Science',
  role: UserRole.ADMIN,
  status: ApprovalStatus.APPROVED,
  passwordHash: 'admin123',
  createdAt: Date.now()
};

const seedPositions: Position[] = [
  { name: 'President', price: 5000, eligibleLevel: 'HND II', electionId: DEFAULT_ELECTION_ID },
  { name: 'Vice President', price: 4000, eligibleLevel: 'HND I', electionId: DEFAULT_ELECTION_ID },
  { name: 'General Secretary', price: 3000, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID },
  { name: 'Financial Secretary', price: 3000, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID },
  { name: 'Treasurer', price: 3000, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID },
  { name: 'Director of Socials', price: 2500, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID },
  { name: 'P.R.O', price: 2500, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID },
  { name: 'Director of Sports', price: 2500, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID },
  { name: 'Director of Software', price: 2500, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID }
];

const seedDepartments = [
  'Computer Science',
  'Software Engineering',
  'Cyber Security',
  'Information Systems',
  'Information Technology'
];

const seedCandidates: Candidate[] = [
  {
    id: 'c-1',
    name: 'Chioma Okeke',
    matricNo: 'CS/2021/001',
    department: 'Computer Science',
    position: 'President',
    manifesto: 'My vision is a NACOS that connects every student to industry opportunities. I will launch the "Code & Earn" initiative and ensure transparent dues management.',
    photoUrl: 'https://picsum.photos/200/200?random=1',
    electionId: DEFAULT_ELECTION_ID
  },
  {
    id: 'c-2',
    name: 'Ahmed Ibrahim',
    matricNo: 'CS/2021/045',
    department: 'Computer Science',
    position: 'President',
    manifesto: 'Inclusivity is key. I promise to organize more tutorials for freshers and ensure the departmental laboratory is accessible 24/7.',
    photoUrl: 'https://picsum.photos/200/200?random=2',
    electionId: DEFAULT_ELECTION_ID
  }
];

const defaultSettings: ElectionSettings = {
  startDate: new Date().toISOString().split('T')[0],
  endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
  isVotingEnabled: true,
  electionId: DEFAULT_ELECTION_ID
};

const seedExecutives: OutgoingExecutive[] = [
  {
    id: 'exec-1',
    fullName: 'David Olawale',
    position: 'President',
    session: '2025/2026 Administration',
    startDate: '2025-01-01',
    endDate: '2026-01-01',
    biography: 'Served as the president, focusing on student welfarism and academic excellence.',
    achievements: 'Launched the Code & Earn initiative. Secured 50 laptops for the department.',
    appreciationMessage: 'Thank you for your support throughout my tenure. It was an honor to serve.',
    quote: 'Leadership is service, not position.',
    profileImage: 'https://picsum.photos/400/500?random=10',
    status: ExecutiveStatus.OUTGOING,
    createdAt: Date.now()
  },
  {
    id: 'exec-2',
    fullName: 'Sarah Johnson',
    position: 'Vice President',
    session: '2025/2026 Administration',
    startDate: '2025-01-01',
    endDate: '2026-01-01',
    biography: 'Focused on student inclusivity and tech bootcamps.',
    achievements: 'Organized 3 major hackathons. Mentored 100+ freshers.',
    appreciationMessage: 'I am grateful to everyone who contributed to our success.',
    quote: 'Great things in business are never done by one person.',
    profileImage: 'https://picsum.photos/400/500?random=11',
    status: ExecutiveStatus.OUTGOING,
    createdAt: Date.now()
  }
];

// Helper to simulate delay for Mock Mode
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Listener = (data?: any) => void;

export interface IDatabaseService {
  subscribe(event: string, callback: Listener): () => void;
  connectToLiveUpdates(event: string, callback: Listener): () => void;
  
  // Elections
  getElections(): Promise<Election[]>;
  getElection(id: string): Promise<Election | null>;
  getActiveElection(): Promise<Election | null>;
  createElection(adminId: string, data: Omit<Election, 'createdAt' | 'updatedAt'>): Promise<Election>;
  updateElection(adminId: string, election: Partial<Election> & { id: string }): Promise<Election>;
  deleteElection(adminId: string, electionId: string): Promise<void>;
  archiveElection(adminId: string, electionId: string): Promise<Election>;
  setElectionStatus(adminId: string, electionId: string, status: ElectionStatus): Promise<Election>;

  // Settings
  getElectionSettings(electionId?: string): Promise<ElectionSettings>;
  getElectionStats(electionId?: string): Promise<{
      totalApproved: number,
      totalRejected: number,
      totalPending: number,
      totalVotesCast: number,
      distinctVoters: number
  }>;
  updateElectionSettings(adminId: string, settings: ElectionSettings, electionId?: string): Promise<ElectionSettings>;
  
  // Departments
  getDepartments(): Promise<string[]>;
  addDepartment(adminId: string, name: string): Promise<string>;
  removeDepartment(adminId: string, name: string): Promise<void>;
  
  // Positions
  getPositions(electionId?: string): Promise<Position[]>;
  addPosition(adminId: string, name: string, price: number, level: string, electionId?: string): Promise<Position>;
  removePosition(adminId: string, name: string, electionId?: string): Promise<void>;
  syncElectionPositions(adminId: string, electionId: string, desiredPositions: Position[]): Promise<void>;
  
  // Auth & Session
  login(matricNoOrEmail: string, password: string): Promise<User>;
  register(data: Omit<User, 'id' | 'role' | 'status' | 'createdAt'> & { idCardFile?: File }): Promise<User>;
  uploadStudentIdCard(file: File): Promise<void>;
  requestPasswordReset(identifierOrEmail: string): Promise<{ message: string }>;
  completePasswordReset(newPassword: string): Promise<void>;
  claimLegacyAccount(matricNo: string, legacyPassword: string, email: string, newPassword: string): Promise<{ message: string }>;
  getCurrentSessionUser(): Promise<User | null>;
  logout(): Promise<void>;
  getPendingUsers(): Promise<User[]>;
  processRegistration(adminId: string, userId: string, approved: boolean, reason?: string): Promise<void>;
  
  // Aspirants
  registerAspirant(data: Omit<Aspirant, 'id' | 'status' | 'createdAt' | 'paymentStatus'>, electionId?: string): Promise<Aspirant>;
  registerAspirantUser(data: {
      fullName: string, matricNo: string, email?: string, department: string, level: string, passwordHash: string, idCardUrl: string,
      position: string, cgpa: string, manifesto: string, passportUrl: string, resultUrl: string, address: string, phone: string
  }, electionId?: string): Promise<void>;
  getAspirants(electionId?: string): Promise<Aspirant[]>;
  getMyAspirants(matricNo: string): Promise<Aspirant[]>;
  getMyAspirantProfile(matricNo: string, electionId?: string): Promise<Aspirant | null>;
  processAspirant(adminId: string, aspirantId: string, approved: boolean): Promise<void>;
  
  // Payment
  markPaymentAsPending(aspirantId: string, receiptBase64?: string): Promise<void>;
  verifyPayment(adminId: string, aspirantId: string): Promise<void>;

  // Voting
  getCandidates(electionId?: string): Promise<Candidate[]>;
  getVotingCandidates(electionId?: string): Promise<Candidate[]>;
  addCandidate(adminId: string, candidate: Omit<Candidate, 'id'>, electionId?: string): Promise<Candidate>;
  updateCandidate(adminId: string, candidate: Candidate, electionId?: string): Promise<Candidate>;
  removeCandidate(adminId: string, candidateId: string, electionId?: string): Promise<void>;
  castVote(studentId: string, candidateId: string, position: string, electionId?: string): Promise<Vote>;
  getMyVotes(studentId: string, electionId?: string): Promise<Vote[]>;
  getMyElectionEligibility(user: User, electionId: string): Promise<{ eligible: boolean; reason?: string }>;
  getMyVotingProgress(studentId: string, electionId: string): Promise<{ positions: { position: string; voted: boolean }[]; completed: number; total: number }>;
  getResults(electionId?: string): Promise<{candidateId: string, count: number}[]>;
  getMyCandidateVoteCount(studentMatricNo: string, electionId?: string): Promise<number | null>;
  
  // Analytics
  getAuditLogs(adminId: string, electionId?: string): Promise<AuditLog[]>;
  getDepartmentStats(electionId?: string): Promise<{name: string, count: number}[]>;
  getVoterBreakdown(electionId?: string): Promise<{
      byLevel: {name: string, count: number}[],
      byDepartment: {name: string, count: number}[]
  }>;

  // Outgoing Executives
  getOutgoingExecutives(): Promise<OutgoingExecutive[]>;
  addOutgoingExecutive(adminId: string, exec: Omit<OutgoingExecutive, 'id' | 'createdAt'>): Promise<OutgoingExecutive>;
  updateOutgoingExecutive(adminId: string, exec: OutgoingExecutive): Promise<OutgoingExecutive>;
  deleteOutgoingExecutive(adminId: string, execId: string): Promise<void>;
}

// ----------------------------------------------------------------------
// 1. LOCAL MOCK DB (Browser Storage - For Demo/Prototyping)
// ----------------------------------------------------------------------

export class MockDB implements IDatabaseService {
  private listeners: Record<string, Listener[]> = {};
  private memoryStore: Record<string, string> = {};

  constructor() {
    this.init();
    console.log("MockDB Initialized (Demo Mode - LocalStorage with Multi-Election)");
    
    // Listen for storage events to support multi-tab real-time updates
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key === VOTES_KEY) {
          this.emit('vote_update', null);
        }
        if (event.key === USERS_KEY) {
          this.emit('user_update', null);
        }
        if (event.key === ELECTIONS_KEY) {
          this.emit('election_update', null);
        }
      });
    }
  }

  public subscribe(event: string, callback: Listener): () => void {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(callback);
    return () => {
      this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    };
  }

  public connectToLiveUpdates(event: string, callback: Listener): () => void {
    return this.subscribe(event, callback);
  }

  private emit(event: string, data?: any) {
    if (this.listeners[event]) {
      this.listeners[event].forEach(cb => cb(data));
    }
  }

  private getStorage(): { getItem: (k: string) => string | null, setItem: (k: string, v: string) => void } {
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
    return {
      getItem: (k: string) => this.memoryStore[k] || null,
      setItem: (k: string, v: string) => { this.memoryStore[k] = v; }
    };
  }

  private init() {
    try {
      const storage = this.getStorage();
      if (!storage.getItem(ELECTIONS_KEY)) {
        storage.setItem(ELECTIONS_KEY, JSON.stringify([DEFAULT_ELECTION]));
      }

      if (!storage.getItem(USERS_KEY)) {
        storage.setItem(USERS_KEY, JSON.stringify([seedAdmin]));
      }
      if (!storage.getItem(POSITIONS_KEY)) {
        storage.setItem(POSITIONS_KEY, JSON.stringify(seedPositions));
      }
      if (!storage.getItem(DEPARTMENTS_KEY)) {
        storage.setItem(DEPARTMENTS_KEY, JSON.stringify(seedDepartments));
      }
      if (!storage.getItem(CANDIDATES_KEY)) {
        storage.setItem(CANDIDATES_KEY, JSON.stringify(seedCandidates));
      }
      if (!storage.getItem(VOTES_KEY)) {
        storage.setItem(VOTES_KEY, JSON.stringify([]));
      }
      if (!storage.getItem(AUDIT_KEY)) {
        storage.setItem(AUDIT_KEY, JSON.stringify([]));
      }
      if (!storage.getItem(SETTINGS_KEY)) {
        storage.setItem(SETTINGS_KEY, JSON.stringify(defaultSettings));
      }
      if (!storage.getItem(ASPIRANTS_KEY)) {
        storage.setItem(ASPIRANTS_KEY, JSON.stringify([]));
      }
      if (!storage.getItem(EXECUTIVES_KEY)) {
        storage.setItem(EXECUTIVES_KEY, JSON.stringify(seedExecutives));
      }
    } catch (e) {
      console.warn("Could not initialize local storage (Quota exceeded?)", e);
    }
  }

  private getItems<T>(key: string): T[] {
    const item = this.getStorage().getItem(key);
    return item ? JSON.parse(item) : [];
  }

  private setItems<T>(key: string, items: T[]) {
    try {
      this.getStorage().setItem(key, JSON.stringify(items));
    } catch (e: any) {
      if (e.name === 'QuotaExceededError' || e.code === 22) {
         throw new Error("Demo storage quota exceeded. Please clear some data or use smaller images.");
      }
      throw e;
    }
  }
  
  private getItem<T>(key: string): T | null {
    const item = this.getStorage().getItem(key);
    return item ? JSON.parse(item) : null;
  }

  private setItem<T>(key: string, item: T) {
    try {
      this.getStorage().setItem(key, JSON.stringify(item));
    } catch (e: any) {
      if (e.name === 'QuotaExceededError' || e.code === 22) {
         throw new Error("Demo storage quota exceeded.");
      }
      throw e;
    }
  }


  private addAudit(actorId: string, role: UserRole, action: string, details: string, targetId?: string, electionId?: string) {
    try {
        const logs = this.getItems<AuditLog>(AUDIT_KEY);
        if (logs.length > 100) logs.pop();
        
        logs.unshift({
            id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            actorId,
            actorRole: role,
            actionType: action,
            details,
            targetId,
            electionId: electionId || DEFAULT_ELECTION_ID,
            timestamp: Date.now()
        });
        this.setItems(AUDIT_KEY, logs);
    } catch (e) {
        console.warn("Could not save audit log due to storage limits");
    }
  }

  // --- ELECTIONS (MockDB) ---
  async getElections(): Promise<Election[]> {
    await delay(150);
    const elections = this.getItems<Election>(ELECTIONS_KEY);
    return elections || [];
  }

  async getElection(id: string): Promise<Election | null> {
    const elections = await this.getElections();
    return elections.find(e => e.id === id) || null;
  }

  async getActiveElection(): Promise<Election | null> {
    const elections = await this.getElections();
    return elections.find(e => e.status === 'live') || null;
  }

  async createElection(adminId: string, data: Omit<Election, 'createdAt' | 'updatedAt'>): Promise<Election> {
    await delay(300);
    const elections = await this.getElections();
    if (elections.some(e => e.id === data.id)) {
      throw new Error(`Election with ID "${data.id}" already exists.`);
    }

    const sessionVal = data.academicSession || data.session || '2025/2026';
    const newElection: Election = {
      ...data,
      academicSession: sessionVal,
      session: sessionVal,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      createdBy: adminId
    };

    // If new election is set to live and allowConcurrentLive is false, close other live elections
    if (newElection.status === 'live' && !newElection.allowConcurrentLive) {
      elections.forEach(e => {
        if (e.status === 'live') {
          e.status = 'closed';
          e.isVotingEnabled = false;
          e.updatedAt = Date.now();
        }
      });
    }

    elections.unshift(newElection);
    this.setItems(ELECTIONS_KEY, elections);
    this.addAudit(adminId, UserRole.ADMIN, 'election_created', `Created election: ${newElection.title}`, newElection.id, newElection.id);
    this.emit('election_update', newElection);
    return newElection;
  }

  async updateElection(adminId: string, election: Partial<Election> & { id: string }): Promise<Election> {
    await delay(250);
    const elections = await this.getElections();
    const idx = elections.findIndex(e => e.id === election.id);
    if (idx === -1) throw new Error("Election not found");

    if (election.status === 'live' && !election.allowConcurrentLive && elections[idx].status !== 'live') {
      elections.forEach(e => {
        if (e.id !== election.id && e.status === 'live') {
          e.status = 'closed';
          e.isVotingEnabled = false;
          e.updatedAt = Date.now();
        }
      });
    }

    const resolvedSession = election.academicSession || election.session || elections[idx].academicSession || elections[idx].session || '2025/2026';
    const updated: Election = {
      ...elections[idx],
      ...election,
      academicSession: resolvedSession,
      session: resolvedSession,
      updatedAt: Date.now()
    };
    elections[idx] = updated;
    this.setItems(ELECTIONS_KEY, elections);
    this.addAudit(adminId, UserRole.ADMIN, 'election_updated', `Updated election: ${updated.title}`, updated.id, updated.id);
    this.emit('election_update', updated);
    return updated;
  }

  async deleteElection(adminId: string, electionId: string): Promise<void> {
    await delay(250);
    // CRITICAL SAFETY CHECK: Cannot delete election containing votes!
    const votes = this.getItems<Vote>(VOTES_KEY);
    const hasVotes = votes.some(v => (v.electionId || DEFAULT_ELECTION_ID) === electionId);
    if (hasVotes) {
      throw new Error("Cannot delete election containing vote records. Please archive the election instead to preserve the permanent audit trail.");
    }
    if (electionId === DEFAULT_ELECTION_ID) {
      throw new Error("Cannot delete the primary live NACOS election record. It can only be archived.");
    }

    let elections = await this.getElections();
    const target = elections.find(e => e.id === electionId);
    elections = elections.filter(e => e.id !== electionId);
    this.setItems(ELECTIONS_KEY, elections);

    // Clean up draft positions and candidates belonging to this election
    let candidates = this.getItems<Candidate>(CANDIDATES_KEY);
    candidates = candidates.filter(c => (c.electionId || DEFAULT_ELECTION_ID) !== electionId);
    this.setItems(CANDIDATES_KEY, candidates);

    let positions = this.getItems<Position>(POSITIONS_KEY);
    positions = positions.filter(p => (p.electionId || DEFAULT_ELECTION_ID) !== electionId);
    this.setItems(POSITIONS_KEY, positions);

    this.addAudit(adminId, UserRole.ADMIN, 'election_deleted', `Deleted draft election: ${target?.title || electionId}`, electionId, electionId);
    this.emit('election_update', null);
  }

  async archiveElection(adminId: string, electionId: string): Promise<Election> {
    return this.setElectionStatus(adminId, electionId, 'archived');
  }

  async setElectionStatus(adminId: string, electionId: string, status: ElectionStatus): Promise<Election> {
    return this.updateElection(adminId, { 
      id: electionId, 
      status,
      isVotingEnabled: status === 'live'
    });
  }

  // --- SETTINGS & STATS ---
  async getElectionSettings(electionId?: string): Promise<ElectionSettings> {
    await delay(150);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const elections = this.getItems<Election>(ELECTIONS_KEY);
    const election = elections.find(e => e.id === targetElectionId);
    if (election) {
      return {
        startDate: election.startDate,
        endDate: election.endDate,
        isVotingEnabled: election.status === 'live' && election.isVotingEnabled,
        electionId: election.id
      };
    }
    return {
      startDate: '',
      endDate: '',
      isVotingEnabled: false,
      electionId: targetElectionId
    };
  }

  async getElectionStats(electionId?: string): Promise<{
      totalApproved: number,
      totalRejected: number,
      totalPending: number,
      totalVotesCast: number,
      distinctVoters: number
  }> {
    await delay(150);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const users = this.getItems<User>(USERS_KEY).filter(u => u.role === 'student');
    const votes = this.getItems<Vote>(VOTES_KEY).filter(v => (v.electionId || DEFAULT_ELECTION_ID) === targetElectionId);

    // Scoped eligibility filtering if configured
    const elections = this.getItems<Election>(ELECTIONS_KEY);
    const currentElection = elections.find(e => e.id === targetElectionId);
    let eligibleUsers = users;
    if (currentElection?.eligibleLevels && !currentElection.eligibleLevels.includes('All')) {
      eligibleUsers = eligibleUsers.filter(u => u.level && currentElection.eligibleLevels!.includes(u.level));
    }
    if (currentElection?.eligibleDepartments && !currentElection.eligibleDepartments.includes('All')) {
      eligibleUsers = eligibleUsers.filter(u => u.department && currentElection.eligibleDepartments!.includes(u.department));
    }

    const totalApproved = eligibleUsers.filter(u => u.status === 'approved').length;
    const totalRejected = eligibleUsers.filter(u => u.status === 'rejected').length;
    const totalPending = eligibleUsers.filter(u => u.status === 'pending' || !u.status).length;
    const totalVotesCast = votes.length;
    const approvedUserIds = new Set(eligibleUsers.filter(u => u.status === 'approved').map(u => u.id));
    const distinctVoters = new Set(votes.map(v => v.studentId).filter(id => approvedUserIds.has(id))).size;
    return { totalApproved, totalRejected, totalPending, totalVotesCast, distinctVoters };
  }

  async updateElectionSettings(adminId: string, settings: ElectionSettings, electionId?: string): Promise<ElectionSettings> {
    await delay(200);
    const targetElectionId = electionId || settings.electionId || DEFAULT_ELECTION_ID;
    const elections = this.getItems<Election>(ELECTIONS_KEY);
    const idx = elections.findIndex(e => e.id === targetElectionId);
    if (idx === -1) {
      throw new Error(`Election "${targetElectionId}" not found.`);
    }
    elections[idx].startDate = settings.startDate;
    elections[idx].endDate = settings.endDate;
    elections[idx].isVotingEnabled = settings.isVotingEnabled && elections[idx].status === 'live';
    elections[idx].updatedAt = Date.now();
    this.setItems(ELECTIONS_KEY, elections);
    this.addAudit(adminId, UserRole.ADMIN, 'settings_updated', `Updated election settings for ${targetElectionId}`, targetElectionId, targetElectionId);
    return {
      ...settings,
      isVotingEnabled: elections[idx].isVotingEnabled,
      electionId: targetElectionId
    };
  }

  // --- DEPARTMENTS ---
  async getDepartments(): Promise<string[]> {
    await delay(150);
    return this.getItems<string>(DEPARTMENTS_KEY);
  }

  async addDepartment(adminId: string, name: string): Promise<string> {
    const depts = this.getItems<string>(DEPARTMENTS_KEY);
    if (depts.includes(name)) throw new Error("Department already exists");
    depts.push(name);
    this.setItems(DEPARTMENTS_KEY, depts);
    return name;
  }

  async removeDepartment(adminId: string, name: string): Promise<void> {
    let depts = this.getItems<string>(DEPARTMENTS_KEY);
    depts = depts.filter(d => d !== name);
    this.setItems(DEPARTMENTS_KEY, depts);
  }

  // --- POSITIONS ---
  async getPositions(electionId?: string): Promise<Position[]> {
    await delay(150);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const pos = this.getItems<any>(POSITIONS_KEY);
    if (pos.length > 0 && typeof pos[0] === 'string') {
        return pos.map((p: string) => ({ name: p, price: 0, eligibleLevel: 'All', electionId: DEFAULT_ELECTION_ID }));
    }
    return (pos as Position[]).filter(p => (p.electionId || DEFAULT_ELECTION_ID) === targetElectionId);
  }

  async addPosition(adminId: string, name: string, price: number, level: string, electionId?: string): Promise<Position> {
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const positions = this.getItems<Position>(POSITIONS_KEY);
    if (positions.some(p => p.name.toLowerCase() === name.toLowerCase() && (p.electionId || DEFAULT_ELECTION_ID) === targetElectionId)) {
      throw new Error(`Position "${name}" already exists in this election`);
    }
    const newPos: Position = { id: `pos-${Date.now()}`, name, price, eligibleLevel: level, electionId: targetElectionId };
    positions.push(newPos);
    this.setItems(POSITIONS_KEY, positions);
    this.addAudit(adminId, UserRole.ADMIN, 'position_added', `Added position ${name} to election`, newPos.id, targetElectionId);
    return newPos;
  }

  async removePosition(adminId: string, name: string, electionId?: string): Promise<void> {
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const candidates = this.getItems<Candidate>(CANDIDATES_KEY).filter(
      c => (c.electionId || DEFAULT_ELECTION_ID) === targetElectionId && c.position.toLowerCase() === name.toLowerCase()
    );
    const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY).filter(
      a => (a.electionId || DEFAULT_ELECTION_ID) === targetElectionId && a.position.toLowerCase() === name.toLowerCase()
    );
    const votes = this.getItems<Vote>(VOTES_KEY).filter(
      v => (v.electionId || DEFAULT_ELECTION_ID) === targetElectionId && v.position.toLowerCase() === name.toLowerCase()
    );
    if (candidates.length > 0 || aspirants.length > 0 || votes.length > 0) {
      throw new Error(`Cannot remove position "${name}" because candidates, aspirants, or votes exist for it in this election.`);
    }

    let positions = this.getItems<Position>(POSITIONS_KEY);
    positions = positions.filter(p => !(p.name === name && (p.electionId || DEFAULT_ELECTION_ID) === targetElectionId));
    this.setItems(POSITIONS_KEY, positions);
    this.addAudit(adminId, UserRole.ADMIN, 'position_removed', `Removed position ${name} from election`, undefined, targetElectionId);
  }

  async syncElectionPositions(adminId: string, electionId: string, desiredPositions: Position[]): Promise<void> {
    const allPositions = this.getItems<Position>(POSITIONS_KEY);
    const currentForElection = allPositions.filter(p => (p.electionId || DEFAULT_ELECTION_ID) === electionId);

    // Block removal of any position currently referenced by candidates/aspirants/votes
    for (const oldPos of currentForElection) {
      const stillPresent = desiredPositions.some(d => d.name.toLowerCase() === oldPos.name.toLowerCase());
      if (!stillPresent) {
        await this.removePosition(adminId, oldPos.name, electionId);
      }
    }

    // Re-read after removals, then update existing or insert new positions
    const remaining = this.getItems<Position>(POSITIONS_KEY).filter(
      p => (p.electionId || DEFAULT_ELECTION_ID) !== electionId
    );
    const updatedForElection: Position[] = desiredPositions.map(d => {
      const prev = currentForElection.find(p => p.name.toLowerCase() === d.name.toLowerCase());
      return {
        id: prev?.id || `pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: d.name.trim(),
        price: Number(d.price) || 0,
        eligibleLevel: d.eligibleLevel || 'All',
        electionId
      };
    });

    this.setItems(POSITIONS_KEY, [...remaining, ...updatedForElection]);
    this.addAudit(adminId, UserRole.ADMIN, 'positions_synced', `Synchronized ${updatedForElection.length} positions`, electionId, electionId);
  }

  // --- AUTH ---
  async login(matricNoOrEmail: string, password: string): Promise<User> {
    await delay(400);
    const key = matricNoOrEmail.trim().toLowerCase();
    const users = this.getItems<User>(USERS_KEY);
    const user = users.find(
      u => (u.matricNo.toLowerCase() === key || (u.email && u.email.toLowerCase() === key)) && u.passwordHash === password
    );
    
    if (!user) throw new Error('Invalid credentials');
    
    if (user.role === UserRole.STUDENT && user.status !== ApprovalStatus.APPROVED) {
        if (user.status === ApprovalStatus.REJECTED) throw new Error(`Registration rejected: ${user.rejectionReason}`);
        throw new Error('Account pending approval');
    }
    return user;
  }

  async requestPasswordReset(identifierOrEmail: string): Promise<{ message: string }> {
    await delay(200);
    const key = identifierOrEmail.trim().toLowerCase();
    const users = this.getItems<User>(USERS_KEY);
    const found = users.find(u => u.matricNo.toLowerCase() === key || (u.email && u.email.toLowerCase() === key));
    if (!found) {
      throw new Error('No registered account matched that identifier.');
    }
    return { message: `Password reset instructions prepared for ${found.email || found.matricNo} (Demo Mode).` };
  }

  async completePasswordReset(newPassword: string): Promise<void> {
    await delay(200);
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
  }

  async claimLegacyAccount(matricNo: string, legacyPassword: string, email: string, newPassword: string): Promise<{ message: string }> {
    await delay(200);
    const users = this.getItems<User>(USERS_KEY);
    const idx = users.findIndex(u => u.matricNo.toLowerCase() === matricNo.trim().toLowerCase());
    if (idx === -1 || users[idx].passwordHash !== legacyPassword) {
      throw new Error('Invalid matric number or legacy password.');
    }
    users[idx].email = email.trim();
    users[idx].passwordHash = newPassword;
    this.setItems(USERS_KEY, users);
    return { message: 'Legacy account claimed and updated (Demo Mode).' };
  }

  async getCurrentSessionUser(): Promise<User | null> {
    return null;
  }

  async logout(): Promise<void> {
    // Handled via sessionService in Demo Mode
  }

  async register(data: Omit<User, 'id' | 'role' | 'status' | 'createdAt'> & { idCardFile?: File }): Promise<User> {
    await delay(500);
    const users = this.getItems<User>(USERS_KEY);
    const existingIndex = users.findIndex(u => u.matricNo === data.matricNo);
    
    if (existingIndex !== -1) {
        const existingUser = users[existingIndex];
        if (existingUser.status === ApprovalStatus.REJECTED) {
             const updatedUser: User = {
                ...existingUser,
                fullName: data.fullName,
                department: data.department,
                level: data.level,
                passwordHash: data.passwordHash,
                idCardUrl: data.idCardUrl || existingUser.idCardUrl,
                status: ApprovalStatus.PENDING,
                rejectionReason: undefined,
                createdAt: Date.now()
             };
             users[existingIndex] = updatedUser;
             this.setItems(USERS_KEY, users);
             this.addAudit('system', UserRole.GUEST, 'registration_resubmitted', `User ${updatedUser.fullName} re-registered`, updatedUser.id);
             this.emit('user_update', updatedUser);
             return updatedUser;
        } else {
             throw new Error('Matric number already registered');
        }
    }

    const newUser: User = {
      ...data,
      id: `u-${Date.now()}`,
      role: UserRole.STUDENT,
      status: ApprovalStatus.PENDING,
      createdAt: Date.now(),
      idCardUrl: data.idCardUrl || 'https://picsum.photos/400/300?grayscale'
    };
    users.push(newUser);
    this.setItems(USERS_KEY, users);
    
    this.addAudit('system', UserRole.GUEST, 'registration_submitted', `User ${newUser.fullName} registered`, newUser.id);
    this.emit('user_update', newUser);
    return newUser;
  }

  async uploadStudentIdCard(_file: File): Promise<void> {
    throw new Error('ID card upload is available after email confirmation in the live portal.');
  }

  async getPendingUsers(): Promise<User[]> {
    await delay(200);
    return this.getItems<User>(USERS_KEY).filter(u => u.status === ApprovalStatus.PENDING);
  }

  async processRegistration(adminId: string, userId: string, approved: boolean, reason?: string): Promise<void> {
    await delay(300);
    const users = this.getItems<User>(USERS_KEY);
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) throw new Error('User not found');
    const user = users[idx];
    user.status = approved ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED;
    if (!approved && reason) user.rejectionReason = reason;
    this.setItems(USERS_KEY, users);
    this.addAudit(adminId, UserRole.ADMIN, approved ? 'registration_approved' : 'registration_rejected', `User ${user.matricNo} processed`, userId);
    this.emit('user_update', user);
  }

  // --- ASPIRANTS ---
  async registerAspirant(data: Omit<Aspirant, 'id' | 'status' | 'createdAt' | 'paymentStatus'>, electionId?: string): Promise<Aspirant> {
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const election = await this.getElection(targetElectionId);
    if (!isAspirantRegistrationAvailable(election)) {
      throw new Error('Aspirant registration is only available for scheduled or live elections currently accepting applications.');
    }
    await delay(500);
    const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY);
    if (aspirants.some(a => a.matricNo === data.matricNo && (a.electionId || DEFAULT_ELECTION_ID) === targetElectionId)) {
      throw new Error('You have already applied for this election.');
    }
    const newAspirant: Aspirant = {
        ...data,
        id: `asp-${Date.now()}`,
        electionId: targetElectionId,
        status: ApprovalStatus.PENDING,
        paymentStatus: PaymentStatus.UNPAID,
        createdAt: Date.now()
    };
    aspirants.push(newAspirant);
    this.setItems(ASPIRANTS_KEY, aspirants);
    this.addAudit('system', UserRole.GUEST, 'aspirant_applied', `New aspirant: ${data.fullName}`, newAspirant.id, targetElectionId);
    return newAspirant;
  }

  async registerAspirantUser(data: {
      fullName: string, matricNo: string, email?: string, department: string, level: string, passwordHash: string, idCardUrl: string,
      position: string, cgpa: string, manifesto: string, passportUrl: string, resultUrl: string, address: string, phone: string
  }, electionId?: string): Promise<void> {
      const targetElectionId = electionId || DEFAULT_ELECTION_ID;
      const election = await this.getElection(targetElectionId);
      if (!isAspirantRegistrationAvailable(election)) {
        throw new Error('Aspirant registration is only available for scheduled or live elections currently accepting applications.');
      }

      await this.register({
          fullName: data.fullName,
          matricNo: data.matricNo,
          email: data.email,
          department: data.department,
          level: data.level,
          passwordHash: data.passwordHash,
          idCardUrl: data.idCardUrl
      });
      
      await this.registerAspirant({
          fullName: data.fullName,
          matricNo: data.matricNo,
          department: data.department,
          level: data.level,
          position: data.position,
          cgpa: data.cgpa,
          manifesto: data.manifesto,
          passportUrl: data.passportUrl,
          resultUrl: data.resultUrl,
          address: data.address,
          phone: data.phone
      }, targetElectionId);
  }

  async getAspirants(electionId?: string): Promise<Aspirant[]> {
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY);
    return aspirants.filter(a => (a.electionId || DEFAULT_ELECTION_ID) === targetElectionId);
  }

  async getMyAspirants(matricNo: string): Promise<Aspirant[]> {
    const normalizedMatricNo = matricNo.trim().toLocaleLowerCase();
    return this.getItems<Aspirant>(ASPIRANTS_KEY).filter(
      (aspirant) => aspirant.matricNo.trim().toLocaleLowerCase() === normalizedMatricNo,
    );
  }

  async getMyAspirantProfile(matricNo: string, electionId?: string): Promise<Aspirant | null> {
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY);
    return aspirants.find(a => a.matricNo === matricNo && (a.electionId || DEFAULT_ELECTION_ID) === targetElectionId) || null;
  }

  async markPaymentAsPending(aspirantId: string, receiptBase64?: string): Promise<void> {
      const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY);
      const idx = aspirants.findIndex(a => a.id === aspirantId);
      if (idx !== -1) {
          aspirants[idx].paymentStatus = PaymentStatus.PENDING;
          if (receiptBase64) {
              aspirants[idx].paymentReceiptUrl = receiptBase64;
          }
          this.setItems(ASPIRANTS_KEY, aspirants);
      }
  }

  async verifyPayment(adminId: string, aspirantId: string): Promise<void> {
      const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY);
      const idx = aspirants.findIndex(a => a.id === aspirantId);
      if (idx !== -1) {
          aspirants[idx].paymentStatus = PaymentStatus.PAID;
          this.setItems(ASPIRANTS_KEY, aspirants);
          this.addAudit(adminId, UserRole.ADMIN, 'payment_verified', `Payment verified for ${aspirants[idx].fullName}`, aspirantId, aspirants[idx].electionId);
      }
  }

  async processAspirant(adminId: string, aspirantId: string, approved: boolean): Promise<void> {
    const aspirants = this.getItems<Aspirant>(ASPIRANTS_KEY);
    const idx = aspirants.findIndex(a => a.id === aspirantId);
    if (idx === -1) throw new Error("Aspirant not found");
    const aspirant = aspirants[idx];
    const electionId = aspirant.electionId || DEFAULT_ELECTION_ID;
    
    if (approved) {
        if (aspirant.paymentStatus !== PaymentStatus.PAID) {
            throw new Error("Cannot approve aspirant. Payment has not been verified.");
        }
        
        const candidates = this.getItems<Candidate>(CANDIDATES_KEY);
        if (candidates.some(c => c.matricNo === aspirant.matricNo && (c.electionId || DEFAULT_ELECTION_ID) === electionId)) {
             aspirant.status = ApprovalStatus.APPROVED;
             this.setItems(ASPIRANTS_KEY, aspirants);
             return;
        }
        aspirant.status = ApprovalStatus.APPROVED;
        
        await this.addCandidate(adminId, {
            name: aspirant.fullName,
            matricNo: aspirant.matricNo,
            department: aspirant.department,
            position: aspirant.position,
            manifesto: aspirant.manifesto,
            photoUrl: aspirant.passportUrl,
            level: aspirant.level,
            cgpa: aspirant.cgpa,
            resultUrl: aspirant.resultUrl,
            electionId
        }, electionId);

        const users = this.getItems<User>(USERS_KEY);
        const uIdx = users.findIndex(u => u.matricNo === aspirant.matricNo);
        if (uIdx !== -1) {
            users[uIdx].status = ApprovalStatus.APPROVED;
            this.setItems(USERS_KEY, users);
        }
        this.addAudit(adminId, UserRole.ADMIN, 'aspirant_approved', `Promoted ${aspirant.fullName} to Candidate`, aspirantId, electionId);
    } else {
        aspirant.status = ApprovalStatus.REJECTED;
        this.addAudit(adminId, UserRole.ADMIN, 'aspirant_rejected', `Rejected aspirant ${aspirant.fullName}`, aspirantId, electionId);
    }
    
    this.setItems(ASPIRANTS_KEY, aspirants);
  }

  // --- CANDIDATES & VOTING ---
  async getCandidates(electionId?: string): Promise<Candidate[]> {
    await delay(200);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const candidates = this.getItems<Candidate>(CANDIDATES_KEY);
    return candidates.filter(c => (c.electionId || DEFAULT_ELECTION_ID) === targetElectionId);
  }

  async getVotingCandidates(electionId?: string): Promise<Candidate[]> {
    await delay(200);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const candidates = await this.getCandidates(targetElectionId);
    return candidates.map(c => ({
      id: c.id,
      name: c.name,
      matricNo: c.matricNo,
      department: c.department,
      position: c.position,
      manifesto: c.manifesto || '',
      photoUrl: c.photoUrl || '',
      level: c.level,
      electionId: c.electionId || targetElectionId
    }));
  }

  async addCandidate(adminId: string, candidate: Omit<Candidate, 'id'>, electionId?: string): Promise<Candidate> {
      const targetElectionId = electionId || candidate.electionId || DEFAULT_ELECTION_ID;
      const candidates = this.getItems<Candidate>(CANDIDATES_KEY);
      
      if (candidates.some(c => c.matricNo === candidate.matricNo && (c.electionId || DEFAULT_ELECTION_ID) === targetElectionId)) {
          throw new Error(`Candidate with Matric No ${candidate.matricNo} already exists in this election.`);
      }
      const newCand = { ...candidate, id: `c-${Date.now()}`, electionId: targetElectionId };
      candidates.push(newCand);
      this.setItems(CANDIDATES_KEY, candidates);
      this.addAudit(adminId, UserRole.ADMIN, 'candidate_added', `Added candidate ${candidate.name}`, newCand.id, targetElectionId);
      return newCand;
  }

  async updateCandidate(adminId: string, candidate: Candidate, electionId?: string): Promise<Candidate> {
    const targetElectionId = electionId || candidate.electionId || DEFAULT_ELECTION_ID;
    const candidates = this.getItems<Candidate>(CANDIDATES_KEY);
    const index = candidates.findIndex(c => c.id === candidate.id);
    if (index === -1) throw new Error('Candidate not found');
    candidates[index] = { ...candidate, electionId: targetElectionId };
    this.setItems(CANDIDATES_KEY, candidates);
    this.addAudit(adminId, UserRole.ADMIN, 'candidate_updated', `Updated candidate ${candidate.name}`, candidate.id, targetElectionId);
    return candidates[index];
  }

  async removeCandidate(adminId: string, candidateId: string, electionId?: string): Promise<void> {
      let candidates = this.getItems<Candidate>(CANDIDATES_KEY);
      const target = candidates.find(c => c.id === candidateId);
      candidates = candidates.filter(c => c.id !== candidateId);
      this.setItems(CANDIDATES_KEY, candidates);
      this.addAudit(adminId, UserRole.ADMIN, 'candidate_removed', `Removed candidate ${target?.name || candidateId}`, candidateId, target?.electionId || electionId);
  }

  async castVote(studentId: string, candidateId: string, position: string, electionId?: string): Promise<Vote> {
    await delay(400);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const election = await this.getElection(targetElectionId);
    if (!election) throw new Error("Election not found");
    if (election.status !== 'live' || !election.isVotingEnabled) {
      throw new Error(`Voting is currently closed for "${election.title}".`);
    }
    const now = new Date();
    if (now < new Date(election.startDate) || now > new Date(election.endDate + 'T23:59:59')) {
      throw new Error("Voting is outside the scheduled election timeframe.");
    }

    // Voter verification
    const users = this.getItems<User>(USERS_KEY);
    const student = users.find(u => u.id === studentId);
    if (!student || student.status !== ApprovalStatus.APPROVED) {
      throw new Error("Only approved registered students are eligible to vote.");
    }

    // Eligibility check
    if (election.eligibleLevels && !election.eligibleLevels.includes('All') && student.level) {
      if (!election.eligibleLevels.includes(student.level)) {
        throw new Error(`Your level (${student.level}) is not eligible to vote in this election.`);
      }
    }
    if (election.eligibleDepartments && !election.eligibleDepartments.includes('All') && student.department) {
      if (!election.eligibleDepartments.includes(student.department)) {
        throw new Error(`Your department (${student.department}) is not eligible to vote in this election.`);
      }
    }

    const votes = this.getItems<Vote>(VOTES_KEY);
    if (votes.some(v => v.studentId === studentId && v.position === position && (v.electionId || DEFAULT_ELECTION_ID) === targetElectionId)) {
      throw new Error(`Already voted for ${position} in this election`);
    }

    const newVote: Vote = {
      id: `v-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      studentId, 
      candidateId, 
      position, 
      electionId: targetElectionId,
      timestamp: Date.now()
    };
    votes.push(newVote);
    this.setItems(VOTES_KEY, votes);
    this.addAudit(studentId, UserRole.STUDENT, 'vote_cast', `Voted for ${position} in ${election.title}`, newVote.id, targetElectionId);
    this.emit('vote_update', newVote);
    return newVote;
  }

  async getMyVotes(studentId: string, electionId?: string): Promise<Vote[]> {
    await delay(200);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    return getStudentElectionVotes(
      this.getItems<Vote>(VOTES_KEY).map((vote) => ({ ...vote, electionId: vote.electionId || DEFAULT_ELECTION_ID })),
      studentId,
      targetElectionId
    );
  }

  async getMyElectionEligibility(user: User, electionId: string): Promise<{ eligible: boolean; reason?: string }> {
    const election = this.getItems<Election>(ELECTIONS_KEY).find((candidate) => candidate.id === electionId);
    if (!user || user.status !== ApprovalStatus.APPROVED) return { eligible: false, reason: 'Your registration is not approved.' };
    if (!election || election.status !== 'live' || !election.isVotingEnabled) return { eligible: false, reason: 'Voting is not currently open for this election.' };
    if (election.eligibleLevels?.length && !election.eligibleLevels.includes('All') && !election.eligibleLevels.includes(user.level || '')) return { eligible: false, reason: 'Your academic level is not eligible for this election.' };
    if (election.eligibleDepartments?.length && !election.eligibleDepartments.includes('All') && !election.eligibleDepartments.includes(user.department)) return { eligible: false, reason: 'Your department is not eligible for this election.' };
    return { eligible: true };
  }

  async getMyVotingProgress(studentId: string, electionId: string): Promise<{ positions: { position: string; voted: boolean }[]; completed: number; total: number }> {
    const positions = await this.getPositions(electionId);
    const votes = await this.getMyVotes(studentId, electionId);
    const progress = positions.map(({ name }) => ({ position: name, voted: votes.some((vote) => vote.position.toLowerCase() === name.toLowerCase()) }));
    return { positions: progress, completed: progress.filter((item) => item.voted).length, total: progress.length };
  }

  async getResults(electionId?: string): Promise<{candidateId: string, count: number}[]> {
    await delay(200);
    const targetElectionId = electionId || DEFAULT_ELECTION_ID;
    const candidates = await this.getCandidates(targetElectionId);
    const votes = this.getItems<Vote>(VOTES_KEY).filter(v => (v.electionId || DEFAULT_ELECTION_ID) === targetElectionId);
    const counts: Record<string, number> = {};
    candidates.forEach(c => { counts[c.id] = 0; });
    votes.forEach(v => { counts[v.candidateId] = (counts[v.candidateId] || 0) + 1; });
    return Object.entries(counts).map(([candidateId, count]) => ({ candidateId, count }));
  }

  async getMyCandidateVoteCount(studentMatricNo: string, electionId?: string): Promise<number | null> {
      await delay(200);
      const targetElectionId = electionId || DEFAULT_ELECTION_ID;
      const normalizedMatric = studentMatricNo.trim().toLowerCase();
      const isApprovedAspirant = this.getItems<Aspirant>(ASPIRANTS_KEY).some((aspirant) =>
        (aspirant.electionId || DEFAULT_ELECTION_ID) === targetElectionId &&
        aspirant.status === ApprovalStatus.APPROVED &&
        aspirant.matricNo.trim().toLowerCase() === normalizedMatric
      );
      if (!isApprovedAspirant) return null;
      const candidate = this.getItems<Candidate>(CANDIDATES_KEY).find((entry) =>
        (entry.electionId || DEFAULT_ELECTION_ID) === targetElectionId &&
        entry.matricNo.trim().toLowerCase() === normalizedMatric
      );
      if (!candidate) return null;
      const votes = this.getItems<Vote>(VOTES_KEY).filter(v => (v.electionId || DEFAULT_ELECTION_ID) === targetElectionId);
      return votes.filter(v => v.candidateId === candidate.id).length;
  }

  async getAuditLogs(adminId: string, electionId?: string): Promise<AuditLog[]> {
      const logs = this.getItems<AuditLog>(AUDIT_KEY);
      if (!electionId) return logs;
      return logs.filter(l => !l.electionId || l.electionId === electionId);
  }

  async getDepartmentStats(electionId?: string): Promise<{name: string, count: number}[]> {
    await delay(200);
    const users = this.getItems<User>(USERS_KEY).filter(u => u.role === UserRole.STUDENT);
    const counts: Record<string, number> = {};
    users.forEach(u => { counts[u.department] = (counts[u.department] || 0) + 1; });
    return Object.entries(counts).map(([name, count]) => ({ name, count }));
  }

  async getVoterBreakdown(electionId?: string): Promise<{
      byLevel: {name: string, count: number}[],
      byDepartment: {name: string, count: number}[]
  }> {
      await delay(200);
      const targetElectionId = electionId || DEFAULT_ELECTION_ID;
      const users = this.getItems<User>(USERS_KEY);
      const votes = this.getItems<Vote>(VOTES_KEY).filter(v => (v.electionId || DEFAULT_ELECTION_ID) === targetElectionId);
      const votingStudentIds = new Set(votes.map(v => v.studentId));
      
      const levelCounts: Record<string, number> = {};
      const deptCounts: Record<string, number> = {};
      users.forEach(u => {
          if (votingStudentIds.has(u.id)) {
              const level = u.level || 'Unknown';
              levelCounts[level] = (levelCounts[level] || 0) + 1;
              deptCounts[u.department] = (deptCounts[u.department] || 0) + 1;
          }
      });

      return {
          byLevel: Object.entries(levelCounts).map(([name, count]) => ({name, count})),
          byDepartment: Object.entries(deptCounts).map(([name, count]) => ({name, count}))
      };
  }

  // --- OUTGOING EXECUTIVES ---
  async getOutgoingExecutives(): Promise<OutgoingExecutive[]> {
      await delay(200);
      return this.getItems<OutgoingExecutive>(EXECUTIVES_KEY);
  }

  async addOutgoingExecutive(adminId: string, exec: Omit<OutgoingExecutive, 'id' | 'createdAt'>): Promise<OutgoingExecutive> {
      const execs = this.getItems<OutgoingExecutive>(EXECUTIVES_KEY);
      const newExec = {
          ...exec,
          id: `exec-${Date.now()}`,
          createdAt: Date.now()
      };
      execs.push(newExec);
      this.setItems(EXECUTIVES_KEY, execs);
      this.addAudit(adminId, UserRole.ADMIN, 'add_executive', `Added executive ${newExec.fullName}`);
      return newExec;
  }

  async updateOutgoingExecutive(adminId: string, exec: OutgoingExecutive): Promise<OutgoingExecutive> {
      const execs = this.getItems<OutgoingExecutive>(EXECUTIVES_KEY);
      const index = execs.findIndex(e => e.id === exec.id);
      if (index === -1) throw new Error("Executive not found");
      execs[index] = exec;
      this.setItems(EXECUTIVES_KEY, execs);
      this.addAudit(adminId, UserRole.ADMIN, 'update_executive', `Updated executive ${exec.fullName}`);
      return exec;
  }

  async deleteOutgoingExecutive(adminId: string, execId: string): Promise<void> {
      let execs = this.getItems<OutgoingExecutive>(EXECUTIVES_KEY);
      execs = execs.filter(e => e.id !== execId);
      this.setItems(EXECUTIVES_KEY, execs);
      this.addAudit(adminId, UserRole.ADMIN, 'delete_executive', `Deleted an executive record`);
  }
}

function logPerfMetrics(fnName: string, durationMs: number, data: any) {
  console.log(`[PERF] ${fnName}: ${durationMs.toFixed(2)} ms`);
}

// ----------------------------------------------------------------------
// 2. SUPABASE DB (Real Production Database with Graceful Fallbacks)
// ----------------------------------------------------------------------

export class SupabaseDB implements IDatabaseService {
  constructor() {
    console.log("SupabaseDB Initialized (Production Mode with Multi-Election Scoping)");
  }

  public subscribe(event: string, callback: Listener): () => void {
    if (event === 'user_update') {
      const channel = supabase
        .channel('public:users')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, (payload) => {
          callback(payload.new);
        })
        .subscribe();
      return () => { supabase.removeChannel(channel); };
    }
    return () => {};
  }

  public connectToLiveUpdates(event: string, callback: Listener): () => void {
    return this.subscribe(event, callback);
  }

  // --- ELECTIONS (Supabase) ---
  async getElections(): Promise<Election[]> {
    try {
      const { data, error } = await supabase
        .from('elections')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.error("Error loading elections from database:", error);
        return [];
      }
      if (!data || data.length === 0) {
        return [];
      }

      return data.map(this.mapElection);
    } catch (e) {
      console.warn("Could not query elections:", e);
      return [];
    }
  }

  async getElection(id: string): Promise<Election | null> {
    try {
      const { data, error } = await supabase
        .from('elections')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error || !data) {
        return null;
      }
      return this.mapElection(data);
    } catch {
      return null;
    }
  }

  async getActiveElection(): Promise<Election | null> {
    try {
      const { data, error } = await supabase
        .from('elections')
        .select('*')
        .eq('status', 'live')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!error && data) {
        return this.mapElection(data);
      }
    } catch (e) {
      console.warn("Could not query live election:", e);
    }
    return null;
  }

  async createElection(adminId: string, data: Omit<Election, 'createdAt' | 'updatedAt'>): Promise<Election> {
    const academicSession = (data.academicSession || data.session || '').trim();
    if (!academicSession) {
      throw new Error('Academic session is required.');
    }

    const now = Date.now();
    const isVotingEnabled = data.status === 'live' ? Boolean(data.isVotingEnabled) : false;
    const payload = {
      id: data.id,
      title: data.title.trim(),
      academic_session: academicSession,
      description: data.description || '',
      start_date: data.startDate,
      end_date: data.endDate,
      status: data.status,
      is_voting_enabled: isVotingEnabled,
      eligible_levels: data.eligibleLevels || ['All'],
      eligible_departments: data.eligibleDepartments || ['All'],
      aspirant_registration_open: data.aspirantRegistrationOpen ?? true,
      aspirant_fee_required: data.aspirantFeeRequired ?? true,
      min_cgpa_requirement: data.minCgpaRequirement || '2.50',
      allow_concurrent_live: !!data.allowConcurrentLive,
      created_by: adminId,
      created_at: now,
      updated_at: now
    };

    if (data.status === 'live' && !data.allowConcurrentLive) {
      const { error: closeErr } = await supabase
        .from('elections')
        .update({ status: 'closed', is_voting_enabled: false, updated_at: now })
        .eq('status', 'live')
        .neq('id', data.id);
      if (closeErr) {
        throw new Error(`Database Error while closing existing live election: ${closeErr.message}`);
      }
    }

    const { data: resData, error: resError } = await supabase
      .from('elections')
      .insert(payload)
      .select();

    if (resError || !resData || resData.length === 0) {
      const detailMsg = resError?.details ? ` (${resError.details})` : '';
      const hintMsg = resError?.hint ? ` Hint: ${resError.hint}` : '';
      throw new Error(`Database Error: ${resError?.message || 'Failed to create election'}${detailMsg}${hintMsg}`);
    }

    const inserted = resData[0];

    // Keep 1-to-1 election_settings row synchronized
    const { error: settingsErr } = await supabase
      .from('election_settings')
      .upsert(
        {
          election_id: inserted.id,
          start_date: inserted.start_date,
          end_date: inserted.end_date,
          is_voting_enabled: inserted.status === 'live' && Boolean(inserted.is_voting_enabled),
          updated_at: now
        },
        { onConflict: 'election_id' }
      );
    if (settingsErr) {
      throw new Error(`Election created, but failed to initialize election_settings: ${settingsErr.message}`);
    }

    await this.logAudit(adminId, UserRole.ADMIN, 'election_created', `Created election ${data.title}`, data.id, data.id);
    return this.mapElection(inserted);
  }

  async updateElection(adminId: string, election: Partial<Election> & { id: string }): Promise<Election> {
    const academicSession = election.academicSession || election.session;
    const now = Date.now();
    const payload: Record<string, any> = { updated_at: now };

    if (election.title !== undefined) payload.title = election.title.trim();
    if (academicSession !== undefined) payload.academic_session = academicSession.trim();
    if (election.description !== undefined) payload.description = election.description;
    if (election.startDate !== undefined) payload.start_date = election.startDate;
    if (election.endDate !== undefined) payload.end_date = election.endDate;
    if (election.status !== undefined) payload.status = election.status;
    if (election.isVotingEnabled !== undefined) {
      payload.is_voting_enabled = election.status && election.status !== 'live' ? false : election.isVotingEnabled;
    }
    if (election.eligibleLevels !== undefined) payload.eligible_levels = election.eligibleLevels;
    if (election.eligibleDepartments !== undefined) payload.eligible_departments = election.eligibleDepartments;
    if (election.aspirantRegistrationOpen !== undefined) payload.aspirant_registration_open = election.aspirantRegistrationOpen;
    if (election.aspirantFeeRequired !== undefined) payload.aspirant_fee_required = election.aspirantFeeRequired;
    if (election.minCgpaRequirement !== undefined) payload.min_cgpa_requirement = election.minCgpaRequirement;
    if (election.allowConcurrentLive !== undefined) payload.allow_concurrent_live = election.allowConcurrentLive;

    if (election.status === 'live' && !election.allowConcurrentLive) {
      const { error: closeErr } = await supabase
        .from('elections')
        .update({ status: 'closed', is_voting_enabled: false, updated_at: now })
        .eq('status', 'live')
        .neq('id', election.id);
      if (closeErr) {
        throw new Error(`Database Error while closing existing live election: ${closeErr.message}`);
      }
    }

    const { data: resData, error: resError } = await supabase
      .from('elections')
      .update(payload)
      .eq('id', election.id)
      .select();

    if (resError) {
      const detailMsg = resError.details ? ` (${resError.details})` : '';
      const hintMsg = resError.hint ? ` Hint: ${resError.hint}` : '';
      throw new Error(`Database Error: ${resError.message}${detailMsg}${hintMsg}`);
    }

    if (!resData || resData.length === 0) {
      throw new Error(`Election update affected 0 rows for ID "${election.id}". The record does not exist or admin RLS denied update.`);
    }

    const updatedRow = resData[0];

    const { error: settingsErr } = await supabase
      .from('election_settings')
      .upsert(
        {
          election_id: updatedRow.id,
          start_date: updatedRow.start_date,
          end_date: updatedRow.end_date,
          is_voting_enabled: updatedRow.status === 'live' && Boolean(updatedRow.is_voting_enabled),
          updated_at: now
        },
        { onConflict: 'election_id' }
      );
    if (settingsErr) {
      throw new Error(`Failed to synchronize election_settings for "${updatedRow.id}": ${settingsErr.message}`);
    }

    await this.logAudit(adminId, UserRole.ADMIN, 'election_updated', `Updated election ${updatedRow.title}`, updatedRow.id, updatedRow.id);
    return this.mapElection(updatedRow);
  }

  async deleteElection(adminId: string, electionId: string): Promise<void> {
    const { data: hasVotes, error: voteCheckError } = await supabase.rpc('admin_election_has_votes', {
      p_election_id: electionId
    });

    if (voteCheckError || typeof hasVotes !== 'boolean') {
      throw new Error(`Failed to verify vote records before deletion: ${voteCheckError?.message || 'Vote check returned no result.'}`);
    }
    if (hasVotes) {
      throw new Error("Cannot delete election containing vote records. Please archive the election instead to preserve the permanent audit trail.");
    }
    if (electionId === DEFAULT_ELECTION_ID) {
      throw new Error("Cannot delete the primary historical NACOS election record. It can only be archived.");
    }

    const { error: delErr } = await supabase.from('elections').delete().eq('id', electionId);
    if (delErr) {
      throw new Error(`Database Error: ${delErr.message}`);
    }
    await this.logAudit(adminId, UserRole.ADMIN, 'election_deleted', `Deleted draft election ${electionId}`, electionId, electionId);
  }

  async archiveElection(adminId: string, electionId: string): Promise<Election> {
    return this.setElectionStatus(adminId, electionId, 'archived');
  }

  async setElectionStatus(adminId: string, electionId: string, status: ElectionStatus): Promise<Election> {
    const { data, error } = await supabase.rpc('set_election_status_atomic', {
      p_election_id: electionId,
      p_new_status: status
    });

    if (error || !data) {
      throw new Error(error?.message || `Failed to update status for election "${electionId}". Ensure migration 04 is applied and admin session is authenticated.`);
    }

    return this.mapElection(data);
  }

  private mapElection(e: any): Election {
    const sessionVal = e.academic_session || e.session || '';
    return {
      id: e.id,
      title: e.title,
      academicSession: sessionVal,
      session: sessionVal,
      description: e.description || '',
      startDate: e.start_date,
      endDate: e.end_date,
      status: e.status,
      isVotingEnabled: Boolean(e.is_voting_enabled),
      eligibleLevels: e.eligible_levels || ['All'],
      eligibleDepartments: e.eligible_departments || ['All'],
      aspirantRegistrationOpen: e.aspirant_registration_open === true,
      aspirantFeeRequired: e.aspirant_fee_required !== false,
      minCgpaRequirement: e.min_cgpa_requirement || '2.50',
      allowConcurrentLive: Boolean(e.allow_concurrent_live),
      createdAt: Number(e.created_at) || Date.now(),
      updatedAt: Number(e.updated_at) || Date.now(),
      createdBy: e.created_by
    };
  }

  // --- SETTINGS & STATS ---
  async getElectionSettings(electionId?: string): Promise<ElectionSettings> {
    const t0 = performance.now();
    const targetId = electionId || '';
    if (!targetId) {
      return { startDate: '', endDate: '', isVotingEnabled: false, electionId: '' };
    }

    try {
      const [{ data: elData, error: elErr }, { data: esData, error: esErr }] = await Promise.all([
        supabase
          .from('elections')
          .select('id, status, start_date, end_date, is_voting_enabled')
          .eq('id', targetId)
          .maybeSingle(),
        supabase
          .from('election_settings')
          .select('election_id, start_date, end_date, is_voting_enabled')
          .eq('election_id', targetId)
          .maybeSingle()
      ]);

      if (elErr || !elData) {
        const failClosed: ElectionSettings = { startDate: '', endDate: '', isVotingEnabled: false, electionId: targetId };
        logPerfMetrics('getElectionSettings (fail-closed)', performance.now() - t0, failClosed);
        return failClosed;
      }

      const votingEnabled =
        elData.status === 'live' &&
        Boolean(elData.is_voting_enabled) &&
        (esErr || !esData ? true : Boolean(esData.is_voting_enabled));

      const mapped: ElectionSettings = {
        startDate: esData?.start_date || elData.start_date || '',
        endDate: esData?.end_date || elData.end_date || '',
        isVotingEnabled: votingEnabled,
        electionId: elData.id
      };
      logPerfMetrics('getElectionSettings (scoped)', performance.now() - t0, mapped);
      return mapped;
    } catch (e) {
      console.error("Failed to fetch election settings (failing closed):", e);
      return { startDate: '', endDate: '', isVotingEnabled: false, electionId: targetId };
    }
  }

  async getElectionStats(electionId?: string): Promise<{
      totalApproved: number,
      totalRejected: number,
      totalPending: number,
      totalVotesCast: number,
      distinctVoters: number
  }> {
      const t0 = performance.now();
      const targetId = electionId || DEFAULT_ELECTION_ID;

      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_election_analytics', {
        p_election_id: targetId
      });
      if (!rpcErr && rpcData) {
        const stats = {
          totalApproved: Number(rpcData.total_approved) || 0,
          totalRejected: Number(rpcData.total_rejected) || 0,
          totalPending: Number(rpcData.total_pending) || 0,
          totalVotesCast: Number(rpcData.total_votes_cast) || 0,
          distinctVoters: Number(rpcData.distinct_voters) || 0
        };
        logPerfMetrics('getElectionStats (rpc)', performance.now() - t0, stats);
        return stats;
      }

      throw new Error(rpcErr?.message || 'Failed to compute election analytics via get_election_analytics RPC.');
  }

  async updateElectionSettings(adminId: string, settings: ElectionSettings, electionId?: string): Promise<ElectionSettings> {
    const targetId = electionId || settings.electionId;
    if (!targetId) {
      throw new Error('Target election ID is required to update election settings.');
    }

    const { data: existingElection, error: fetchErr } = await supabase
      .from('elections')
      .select('id, status')
      .eq('id', targetId)
      .maybeSingle();

    if (fetchErr || !existingElection) {
      throw new Error(fetchErr?.message || `Election "${targetId}" not found.`);
    }

    if (settings.isVotingEnabled && existingElection.status !== 'live') {
      throw new Error(`Cannot enable voting while election status is "${existingElection.status}". Transition the election to LIVE first.`);
    }

    const now = Date.now();
    const { error: updateErr } = await supabase
      .from('elections')
      .update({
        start_date: settings.startDate,
        end_date: settings.endDate,
        is_voting_enabled: settings.isVotingEnabled,
        updated_at: now
      })
      .eq('id', targetId);

    if (updateErr) {
      throw new Error(`Failed to update election schedule/status: ${updateErr.message}`);
    }

    const { error: upsertErr } = await supabase
      .from('election_settings')
      .upsert(
        {
          election_id: targetId,
          start_date: settings.startDate,
          end_date: settings.endDate,
          is_voting_enabled: settings.isVotingEnabled,
          updated_at: now
        },
        { onConflict: 'election_id' }
      );

    if (upsertErr) {
      throw new Error(`Failed to save election_settings: ${upsertErr.message}`);
    }

    await this.logAudit(adminId, UserRole.ADMIN, 'settings_updated', `Updated settings for election ${targetId}`, targetId, targetId);
    return { ...settings, electionId: targetId };
  }

  async getDepartments(): Promise<string[]> {
    const { data, error } = await supabase.from('departments').select('name').order('name', { ascending: true });
    if (error) {
      throw new Error(`Failed to load departments: ${error.message}`);
    }
    return (data || []).map((d: any) => d.name);
  }

  async addDepartment(adminId: string, name: string): Promise<string> {
    const { error } = await supabase.from('departments').insert({ name });
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'department_added', `Added department ${name}`, name);
    return name;
  }

  async removeDepartment(adminId: string, name: string): Promise<void> {
    const { error } = await supabase.from('departments').delete().eq('name', name);
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'department_removed', `Removed department ${name}`, name);
  }

  async getPositions(electionId?: string): Promise<Position[]> {
    const t0 = performance.now();
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const { data, error } = await supabase
      .from('positions')
      .select('name, price, eligible_level, election_id')
      .eq('election_id', targetId);

    if (error) {
      logPerfMetrics('getPositions', performance.now() - t0, []);
      throw new Error(`Failed to load positions: ${error.message}`);
    }
    const mapped = (data || []).map((d: any) => ({
        name: d.name,
        price: Number(d.price) || 0,
        eligibleLevel: d.eligible_level || 'All',
        electionId: d.election_id
    }));
    logPerfMetrics('getPositions', performance.now() - t0, mapped);
    return mapped;
  }

  async addPosition(adminId: string, name: string, price: number, level: string, electionId?: string): Promise<Position> {
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const { error } = await supabase.from('positions').insert({ 
         name, 
         price, 
         eligible_level: level,
         election_id: targetId
     });
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'position_added', `Added position ${name}`, name, targetId);
    return { name, price, eligibleLevel: level, electionId: targetId };
  }

  async removePosition(adminId: string, name: string, electionId?: string): Promise<void> {
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const [candidateCheck, aspirantCheck, voteCheck] = await Promise.all([
      supabase.from('candidates').select('id', { count: 'exact', head: true }).eq('election_id', targetId).eq('position', name),
      supabase.from('aspirants').select('id', { count: 'exact', head: true }).eq('election_id', targetId).eq('position', name),
      supabase.rpc('admin_position_has_votes', { p_election_id: targetId, p_position: name })
    ]);

    if (candidateCheck.error || aspirantCheck.error || voteCheck.error || typeof voteCheck.data !== 'boolean') {
      throw new Error(`Failed to verify whether position "${name}" can be removed: ${candidateCheck.error?.message || aspirantCheck.error?.message || voteCheck.error?.message || 'Vote check returned no result.'}`);
    }

    if ((candidateCheck.count || 0) > 0 || (aspirantCheck.count || 0) > 0 || voteCheck.data) {
      throw new Error(`Cannot remove position "${name}" because candidates, aspirants, or votes already reference it in this election.`);
    }

    const { error } = await supabase.from('positions').delete().eq('name', name).eq('election_id', targetId);
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'position_removed', `Removed position ${name}`, name, targetId);
  }

  async syncElectionPositions(adminId: string, electionId: string, desiredPositions: Position[]): Promise<void> {
    const existingPositions = await this.getPositions(electionId);

    // 1. Delete removed positions safely
    for (const oldPos of existingPositions) {
      const stillExists = desiredPositions.some(d => d.name.trim().toLowerCase() === oldPos.name.trim().toLowerCase());
      if (!stillExists) {
        await this.removePosition(adminId, oldPos.name, electionId);
      }
    }

    // 2. Insert new positions or update existing price / eligible_level
    for (const pos of desiredPositions) {
      const cleanName = pos.name.trim();
      const match = existingPositions.find(ep => ep.name.trim().toLowerCase() === cleanName.toLowerCase());
      if (!match) {
        await this.addPosition(adminId, cleanName, Number(pos.price) || 0, pos.eligibleLevel || 'All', electionId);
      } else if (match.price !== Number(pos.price) || match.eligibleLevel !== (pos.eligibleLevel || 'All')) {
        const { error: updErr } = await supabase
          .from('positions')
          .update({
            price: Number(pos.price) || 0,
            eligible_level: pos.eligibleLevel || 'All'
          })
          .eq('election_id', electionId)
          .eq('name', match.name);
        if (updErr) {
          throw new Error(`Failed to update position "${match.name}": ${updErr.message}`);
        }
      }
    }
  }

  async login(matricNoOrEmail: string, password: string): Promise<User> {
    const identifier = matricNoOrEmail.trim();
    if (!identifier || !password) {
      throw new Error('Matric number/email and password are required.');
    }
    const { data, error } = await supabase.functions.invoke('student-login', {
      body: { action: 'login', identifier, password }
    });
    if (error || !data?.access_token || !data?.refresh_token) {
      if (error instanceof FunctionsHttpError && error.context instanceof Response) {
        let serverError: string | undefined;
        try {
          const responseBody: unknown = await error.context.clone().json();
          if (
            responseBody !== null &&
            typeof responseBody === 'object' &&
            'error' in responseBody &&
            typeof responseBody.error === 'string' &&
            responseBody.error.trim()
          ) {
            serverError = responseBody.error;
          }
        } catch {
          // Preserve the existing fallback below when the body is unreadable or invalid JSON.
        }
        if (serverError) throw new Error(serverError);
      }
      throw new Error(data?.error || error?.message || 'Invalid email/matric number or password.');
    }

    const { error: sessionError } = await supabase.auth.setSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token
    });
    if (sessionError) throw new Error(`Unable to establish your secure session: ${sessionError.message}`);

    const user = await this.getCurrentSessionUser();
    if (!user) {
      await supabase.auth.signOut();
      throw new Error('Authenticated account has no NACOS profile or registration request. Contact an administrator.');
    }
    return user;
  }

  async requestPasswordReset(identifierOrEmail: string): Promise<{ message: string }> {
    const identifier = identifierOrEmail.trim();
    if (!identifier) {
      throw new Error('Please enter your email address or matric number.');
    }

    const { data, error } = await supabase.functions.invoke('student-login', {
      body: { action: 'reset', identifier }
    });
    if (error) throw new Error(`Password reset failed: ${error.message}`);
    return { message: data?.message || 'If an account matches the details provided, password reset instructions will be sent to its registered email address.' };
  }

  async completePasswordReset(newPassword: string): Promise<void> {
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long.');
    }
    await updatePasswordWithAuth(supabase.auth, newPassword);
  }

  async claimLegacyAccount(matricNo: string, legacyPassword: string, email: string, newPassword: string): Promise<{ message: string }> {
    const cleanMatric = matricNo.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanMatric || !legacyPassword || !cleanEmail || !newPassword) {
      throw new Error('All fields are required to claim your legacy account.');
    }
    if (newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long.');
    }

    // 1. Verify legacy credential server-side without exposing password_hash
    const { data: verifyData, error: verifyErr } = await supabase.rpc('verify_legacy_account_claim', {
      p_matric_no: cleanMatric,
      p_legacy_password: legacyPassword,
      p_email: cleanEmail
    });
    if (verifyErr || !verifyData?.verified) {
      throw new Error(verifyErr?.message || 'Legacy account verification failed.');
    }

    // 2. Create Supabase Auth user with email verification
    const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
      email: cleanEmail,
      password: newPassword,
      options: {
        emailRedirectTo: 'https://nacos-2025-2026.online/#/login',
        data: { matric_no: cleanMatric, legacy_claim: true }
      }
    });
    if (signUpErr || !signUpData.user) {
      throw new Error(signUpErr?.message || 'Could not create Supabase Auth credentials.');
    }

    // 3. Link auth_user_id and scrub legacy password_hash on server
    const { error: linkErr } = await supabase.rpc('complete_legacy_account_link', {
      p_auth_user_id: signUpData.user.id,
      p_matric_no: cleanMatric,
      p_email: cleanEmail,
      p_legacy_password: legacyPassword
    });
    if (linkErr) {
      throw new Error(linkErr.message);
    }

    await supabase.auth.signOut();
    return { message: 'Legacy account linked! Check your email to confirm your address before signing in.' };
  }

  async getCurrentSessionUser(): Promise<User | null> {
    const { data: { session }, error: sessErr } = await supabase.auth.getSession();
    if (sessErr || !session?.user) return null;
    const { data: profile, error } = await supabase.rpc('get_my_registration_status');
    if (error || !profile) return null;
    return this.mapUser(profile, session.user.app_metadata);
  }

  async logout(): Promise<void> {
    await supabase.auth.signOut();
  }

  async register(data: Omit<User, 'id' | 'role' | 'status' | 'createdAt'> & { idCardFile?: File }): Promise<User> {
    const cleanEmail = (data.email || '').trim().toLowerCase();
    const cleanMatric = data.matricNo.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('A valid email address is required for registration and password recovery.');
    }
    if (!data.passwordHash || data.passwordHash.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }

    const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
      email: cleanEmail,
      password: data.passwordHash,
      options: {
        emailRedirectTo: 'https://nacos-2025-2026.online/#/login',
        data: {
          nacos_registration: true,
          full_name: data.fullName.trim(),
          matric_no: cleanMatric,
          department: data.department,
          level: data.level || 'ND I'
        }
      }
    });

    if (signUpErr || !signUpData.user) {
      throw new Error(signUpErr?.message || 'Registration failed during authentication account creation.');
    }

    if (signUpData.session) {
      await supabase.auth.signOut();
    }
    return {
      id: signUpData.user.id,
      authUserId: signUpData.user.id,
      fullName: data.fullName.trim(),
      matricNo: cleanMatric,
      email: cleanEmail,
      department: data.department,
      level: data.level || 'ND I',
      role: UserRole.STUDENT,
      status: ApprovalStatus.PENDING,
      passwordHash: '',
      idCardUrl: undefined,
      createdAt: Date.now()
    };
  }

  async uploadStudentIdCard(file: File): Promise<void> {
    if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      throw new Error('Choose a valid JPG, PNG, or WebP image no larger than 5 MB.');
    }
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) throw new Error('Sign in to your confirmed student account before uploading.');
    const form = new FormData();
    form.append('file', file);
    const { data, error } = await supabase.functions.invoke('upload-student-id-card', { body: form });
    if (error || !data?.path) throw new Error(data?.error || error?.message || 'Could not securely upload the ID card.');
  }

  async getPendingUsers(): Promise<User[]> {
    const [{ data: requests, error: requestError }, { data: legacyUsers, error: usersError }] = await Promise.all([
      supabase.from('student_registration_requests')
        .select('id, auth_user_id, full_name, matric_no, email, department, level, id_card_path, status, rejection_reason, created_at')
        .eq('status', ApprovalStatus.PENDING),
      supabase.from('users')
        .select('id, auth_user_id, full_name, matric_no, email, department, level, role, status, id_card_url, rejection_reason, created_at')
        .eq('status', ApprovalStatus.PENDING)
        .eq('role', UserRole.STUDENT)
    ]);
    if (requestError) throw new Error(requestError.message);
    if (usersError && !legacyUsers) console.warn('Could not load legacy pending student profiles:', usersError.message);
    const requestUsers = await Promise.all((requests || []).map(async (request: any) => {
      let idCardUrl = request.id_card_path;
      if (idCardUrl) {
        const { data: signed } = await supabase.storage.from('student-id-cards').createSignedUrl(idCardUrl, 3600);
        if (signed?.signedUrl) idCardUrl = signed.signedUrl;
      }
      return this.mapUser({ ...request, id: `request:${request.id}`, role: UserRole.STUDENT, id_card_url: idCardUrl });
    }));
    return [...requestUsers, ...(legacyUsers || []).map((user: any) => this.mapUser(user))];
  }

  async processRegistration(adminId: string, userId: string, approved: boolean, reason?: string): Promise<void> {
    if (!userId.startsWith('request:')) {
      throw new Error(
        'This is a legacy student profile, not a new registration request. ' +
        'Use the legacy account-claim and verification workflow; do not approve it through the new registration queue.'
      );
    }
    const rpc = approved ? 'approve_student_registration' : 'reject_student_registration';
    const requestId = userId.slice('request:'.length);
    const args = approved
      ? { p_request_id: requestId }
      : { p_request_id: requestId, p_reason: reason?.trim() || 'Registration could not be verified.' };
    const { error } = await supabase.rpc(rpc, args);
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, approved ? 'approve_user' : 'reject_user', `Processed registration request ${userId}`, userId);
  }

  // --- ASPIRANT METHODS (Supabase) ---
  async registerAspirant(data: Omit<Aspirant, 'id' | 'status' | 'createdAt' | 'paymentStatus'>, electionId?: string): Promise<Aspirant> {
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const election = await this.getElection(targetId);
    if (!isAspirantRegistrationAvailable(election)) {
      throw new Error('Aspirant registration is only available for scheduled or live elections currently accepting applications.');
    }
    const { data: inserted, error } = await supabase.rpc('register_aspirant_application', {
      p_auth_user_id: null,
      p_full_name: data.fullName,
      p_matric_no: data.matricNo,
      p_department: data.department,
      p_level: data.level,
      p_position: data.position,
      p_cgpa: data.cgpa,
      p_manifesto: data.manifesto,
      p_passport_url: data.passportUrl,
      p_result_url: data.resultUrl,
      p_address: data.address || '',
      p_phone: data.phone || '',
      p_election_id: targetId
    });
    if (error || !inserted) {
        throw new Error(error?.message || 'Failed to submit aspirant application.');
    }
    return this.mapAspirant(inserted);
  }

  async registerAspirantUser(data: {
      fullName: string, matricNo: string, email?: string, department: string, level: string, passwordHash: string, idCardUrl: string,
      position: string, cgpa: string, manifesto: string, passportUrl: string, resultUrl: string, address: string, phone: string
  }, electionId?: string): Promise<void> {
      const targetId = electionId || '';
      if (!targetId) {
        throw new Error('Please select an active or scheduled election for your application.');
      }

      const election = await this.getElection(targetId);
      if (!election) {
        throw new Error('Selected election could not be found.');
      }
      if (!isAspirantRegistrationAvailable(election)) {
        throw new Error('Aspirant registration is only available for scheduled or live elections currently accepting applications.');
      }

      await this.registerAspirant({
        fullName: data.fullName.trim(),
        matricNo: data.matricNo.trim(),
        department: data.department,
        level: data.level,
        position: data.position,
        cgpa: data.cgpa,
        manifesto: data.manifesto,
        passportUrl: data.passportUrl,
        resultUrl: data.resultUrl,
        address: data.address,
        phone: data.phone,
        electionId: targetId
      }, targetId);
  }

  async getAspirants(electionId?: string): Promise<Aspirant[]> {
      const t0 = performance.now();
      const targetId = electionId || DEFAULT_ELECTION_ID;
      const { data, error } = await supabase
        .from('aspirants')
        .select('*')
        .eq('election_id', targetId);
      if (error) {
        logPerfMetrics('getAspirants', performance.now() - t0, []);
        throw new Error(`Failed to load aspirants: ${error.message}`);
      }
      const mapped = (data || []).map((a: any) => this.mapAspirant(a));
      logPerfMetrics('getAspirants', performance.now() - t0, mapped);
      return mapped;
  }

  async getMyAspirants(matricNo: string): Promise<Aspirant[]> {
      const t0 = performance.now();
      const { data, error } = await supabase
        .from('aspirants')
        .select('*')
        .eq('matric_no', matricNo);
      if (error) {
        logPerfMetrics('getMyAspirants', performance.now() - t0, []);
        throw new Error(`Failed to load your aspirant applications: ${error.message}`);
      }
      const mapped = (data || []).map((aspirant: any) => this.mapAspirant(aspirant));
      logPerfMetrics('getMyAspirants', performance.now() - t0, mapped);
      return mapped;
  }

  async getMyAspirantProfile(matricNo: string, electionId?: string): Promise<Aspirant | null> {
      const t0 = performance.now();
      const targetId = electionId || DEFAULT_ELECTION_ID;
      const { data, error } = await supabase
        .from('aspirants')
        .select('*')
        .ilike('matric_no', matricNo)
        .eq('election_id', targetId)
        .maybeSingle();

      if (error || !data) {
        logPerfMetrics('getMyAspirantProfile', performance.now() - t0, null);
        return null;
      }
      const mapped = this.mapAspirant(data);
      logPerfMetrics('getMyAspirantProfile', performance.now() - t0, mapped);
      return mapped;
  }

  async markPaymentAsPending(aspirantId: string, receiptBase64?: string): Promise<void> {
      const updateData: any = { payment_status: PaymentStatus.PENDING };
      if (receiptBase64) {
          updateData.payment_receipt_url = receiptBase64;
      }
      const { error } = await supabase.from('aspirants').update(updateData).eq('id', aspirantId);
      if (error) throw new Error(error.message);
  }

  async verifyPayment(adminId: string, aspirantId: string): Promise<void> {
      const { data, error } = await supabase
        .from('aspirants')
        .update({ payment_status: PaymentStatus.PAID })
        .eq('id', aspirantId)
        .select('id, election_id')
        .single();
      if (error) throw new Error(error.message);
      await this.logAudit(adminId, UserRole.ADMIN, 'payment_verified', 'Verified aspirant payment', aspirantId, data?.election_id);
  }

  async processAspirant(adminId: string, aspirantId: string, approved: boolean): Promise<void> {
      const status = approved ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED;
      
      if (approved) {
          const { data: asp } = await supabase.from('aspirants').select('*').eq('id', aspirantId).single();
          if (asp && asp.payment_status !== PaymentStatus.PAID) {
              throw new Error("Cannot approve aspirant. Payment has not been verified.");
          }
          const electionId = asp?.election_id || DEFAULT_ELECTION_ID;
          const { data: existingCand } = await supabase.from('candidates')
            .select('id')
            .eq('matric_no', asp.matric_no)
            .eq('election_id', electionId)
            .maybeSingle();

          if (existingCand) {
               await supabase.from('aspirants').update({ status: ApprovalStatus.APPROVED }).eq('id', aspirantId);
               return;
          }
      }

      const { data: aspirant, error } = await supabase
        .from('aspirants')
        .update({ status })
        .eq('id', aspirantId)
        .select()
        .single();
      
      if (error) throw new Error(error.message);
      
      if (approved && aspirant) {
           const targetElectionId = aspirant.election_id || DEFAULT_ELECTION_ID;
           await this.addCandidate(adminId, {
            name: aspirant.full_name,
            matricNo: aspirant.matric_no,
            department: aspirant.department,
            position: aspirant.position,
            manifesto: aspirant.manifesto,
            photoUrl: aspirant.passport_url,
            level: aspirant.level,
            cgpa: aspirant.cgpa,
            resultUrl: aspirant.result_url,
            electionId: targetElectionId
           }, targetElectionId);

           await supabase
            .from('users')
            .update({ status: ApprovalStatus.APPROVED })
            .eq('matric_no', aspirant.matric_no);
      }
      await this.logAudit(
        adminId,
        UserRole.ADMIN,
        approved ? 'approve_aspirant' : 'reject_aspirant',
        `Processed aspirant ${aspirant?.full_name}`,
        aspirantId,
        aspirant?.election_id || DEFAULT_ELECTION_ID
      );
  }

  private mapAspirant(a: any): Aspirant {
      return {
          id: a.id,
          fullName: a.full_name,
          matricNo: a.matric_no,
          department: a.department,
          level: a.level,
          position: a.position,
          cgpa: a.cgpa,
          manifesto: a.manifesto,
          passportUrl: a.passport_url,
          resultUrl: a.result_url,
          address: a.address,
          phone: a.phone,
          status: a.status,
          paymentStatus: a.payment_status || PaymentStatus.UNPAID,
          paymentReceiptUrl: a.payment_receipt_url,
          electionId: a.election_id || DEFAULT_ELECTION_ID,
          createdAt: Number(a.created_at)
      };
  }

  // --- CANDIDATES & VOTING ---
  async getCandidates(electionId?: string): Promise<Candidate[]> {
    const t0 = performance.now();
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const { data, error } = await supabase
      .from('candidates')
      .select('id, name, matric_no, department, position, manifesto, photo_url, level, cgpa, election_id')
      .eq('election_id', targetId);
    
    if (error) {
      logPerfMetrics('getCandidates', performance.now() - t0, []);
      throw new Error(`Failed to load candidates: ${error.message}`);
    }
    const mapped = (data || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      matricNo: c.matric_no,
      department: c.department,
      position: c.position,
      manifesto: c.manifesto || '',
      photoUrl: c.photo_url || '',
      level: c.level,
      cgpa: c.cgpa,
      electionId: c.election_id || targetId
    }));
    logPerfMetrics('getCandidates', performance.now() - t0, mapped);
    return mapped;
  }

  async getVotingCandidates(electionId?: string): Promise<Candidate[]> {
    const t0 = performance.now();
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const { data, error } = await supabase
      .from('candidates')
      .select('id, name, matric_no, department, position, manifesto, photo_url, level, election_id')
      .eq('election_id', targetId);
    
    if (error) {
      console.error("Supabase getVotingCandidates error:", error);
      logPerfMetrics('getVotingCandidates', performance.now() - t0, []);
      throw new Error(`Failed to load ballot candidates: ${error.message}`);
    }
    const mapped = (data || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      matricNo: c.matric_no,
      department: c.department,
      position: c.position,
      manifesto: c.manifesto || '',
      photoUrl: c.photo_url || '',
      level: c.level,
      electionId: c.election_id || targetId
    }));
    logPerfMetrics('getVotingCandidates', performance.now() - t0, mapped);
    return mapped;
  }

  async addCandidate(adminId: string, candidate: Omit<Candidate, 'id'>, electionId?: string): Promise<Candidate> {
    const targetId = electionId || candidate.electionId || DEFAULT_ELECTION_ID;
    const { data: existing } = await supabase.from('candidates')
      .select('id')
      .eq('matric_no', candidate.matricNo)
      .eq('election_id', targetId)
      .maybeSingle();

    if (existing) {
        throw new Error(`Candidate with Matric No ${candidate.matricNo} already exists in this election.`);
    }

    const dbCand = {
      name: candidate.name,
      matric_no: candidate.matricNo,
      department: candidate.department,
      position: candidate.position,
      manifesto: candidate.manifesto,
      photo_url: candidate.photoUrl,
      level: candidate.level,
      cgpa: candidate.cgpa,
      result_url: candidate.resultUrl,
      election_id: targetId
    };

    const { data, error } = await supabase.from('candidates').insert(dbCand).select().single();
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'add_candidate', `Added ${candidate.name}`, data.id, targetId);
    return { ...candidate, id: data.id, electionId: targetId };
  }

  async updateCandidate(adminId: string, candidate: Candidate, electionId?: string): Promise<Candidate> {
    const targetId = electionId || candidate.electionId || DEFAULT_ELECTION_ID;
    const { error } = await supabase.from('candidates').update({ 
       name: candidate.name,
       matric_no: candidate.matricNo,
       department: candidate.department,
       position: candidate.position,
       manifesto: candidate.manifesto,
       photo_url: candidate.photoUrl,
       election_id: targetId
    }).eq('id', candidate.id);
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'update_candidate', `Updated ${candidate.name}`, candidate.id, targetId);
    return candidate;
  }

  async removeCandidate(adminId: string, candidateId: string, electionId?: string): Promise<void> {
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const { error } = await supabase
      .from('candidates')
      .delete()
      .eq('id', candidateId)
      .eq('election_id', targetId);
    if (error) throw new Error(error.message);
    await this.logAudit(adminId, UserRole.ADMIN, 'remove_candidate', `Removed candidate ${candidateId}`, candidateId, targetId);
  }

  async castVote(studentId: string, candidateId: string, position: string, electionId?: string): Promise<Vote> {
    const targetId = electionId || DEFAULT_ELECTION_ID;

    // Strictly use atomic server-side PostgreSQL RPC; fail closed if unavailable or rejected.
    const { data: rpcVote, error: rpcErr } = await supabase.rpc('cast_vote_atomic', {
      p_candidate_id: candidateId,
      p_position: position,
      p_election_id: targetId
    });

    if (rpcErr || !rpcVote) {
      throw new Error(rpcErr?.message || 'Vote submission rejected by server integrity check.');
    }

    return {
      id: rpcVote.id,
      studentId: rpcVote.student_id,
      candidateId: rpcVote.candidate_id,
      position: rpcVote.position,
      electionId: rpcVote.election_id || targetId,
      timestamp: Number(rpcVote.timestamp)
    };
  }

  async getMyVotes(studentId: string, electionId?: string): Promise<Vote[]> {
    const t0 = performance.now();
    const targetId = electionId || DEFAULT_ELECTION_ID;
    const { data, error } = await supabase
      .from('votes')
      .select('id, student_id, candidate_id, position, election_id, timestamp')
      .eq('student_id', studentId)
      .eq('election_id', targetId);

    if (error) {
      logPerfMetrics('getMyVotes', performance.now() - t0, []);
      throw new Error(`Could not verify your existing votes: ${error.message}`);
    }
    const mapped = (data || []).map((v: any) => ({
      id: v.id,
      studentId: v.student_id,
      candidateId: v.candidate_id,
      position: v.position,
      electionId: v.election_id || targetId,
      timestamp: Number(v.timestamp)
    }));
    const studentVotes = getStudentElectionVotes(mapped, studentId, targetId);
    logPerfMetrics('getMyVotes', performance.now() - t0, studentVotes);
    return studentVotes;
  }

  async getMyElectionEligibility(_user: User, electionId: string): Promise<{ eligible: boolean; reason?: string }> {
    const { data, error } = await supabase.rpc('get_my_election_eligibility', { p_election_id: electionId });
    if (error || !data) throw new Error(error?.message || 'Could not verify election eligibility.');
    return { eligible: data.eligible === true, reason: data.reason };
  }

  async getMyVotingProgress(_studentId: string, electionId: string): Promise<{ positions: { position: string; voted: boolean }[]; completed: number; total: number }> {
    const { data, error } = await supabase.rpc('get_my_voting_progress', { p_election_id: electionId });
    if (error || !data) throw new Error(error?.message || 'Could not load voting progress.');
    return {
      positions: Array.isArray(data.positions) ? data.positions.map((entry: any) => ({ position: String(entry.position), voted: entry.voted === true })) : [],
      completed: Number(data.completed) || 0,
      total: Number(data.total) || 0
    };
  }

  async getResults(electionId?: string): Promise<{candidateId: string, count: number}[]> {
    const t0 = performance.now();
    const targetId = electionId || DEFAULT_ELECTION_ID;

    const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_election_results', {
      p_election_id: targetId
    });

    if (!rpcErr && Array.isArray(rpcCounts)) {
      const mapped = rpcCounts.map((r: any) => ({
        candidateId: r.candidate_id,
        count: Number(r.vote_count) || 0
      }));
      logPerfMetrics('getResults (rpc)', performance.now() - t0, mapped);
      return mapped;
    }

    throw new Error(rpcErr?.message || 'Failed to retrieve election results.');
  }

  async getMyCandidateVoteCount(_studentMatricNo: string, electionId?: string): Promise<number | null> {
      const t0 = performance.now();
      const targetId = electionId || DEFAULT_ELECTION_ID;
      const { data, error } = await supabase.rpc('get_my_candidate_performance', {
        p_election_id: targetId
      });
      if (error) throw new Error(error.message || 'Failed to retrieve your candidate performance.');
      if (data === null) return null;
      const count = Number(data);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error('Candidate performance returned an invalid vote count.');
      }
      logPerfMetrics('getMyCandidateVoteCount (rpc)', performance.now() - t0, count);
      return count;
  }

  async getAuditLogs(adminId: string, electionId?: string): Promise<AuditLog[]> {
    let query = supabase.from('audit_logs').select('*').order('timestamp', { ascending: false });
    if (electionId) {
      query = query.eq('election_id', electionId);
    }
    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to fetch audit logs: ${error.message}`);
    }
    return (data || []).map((l: any) => ({
      id: l.id,
      actorId: l.actor_id,
      actorRole: l.actor_role as UserRole,
      actionType: l.action_type,
      details: l.details,
      electionId: l.election_id,
      timestamp: Number(l.timestamp)
    }));
  }

  async getDepartmentStats(electionId?: string): Promise<{name: string, count: number}[]> {
     const targetId = electionId || DEFAULT_ELECTION_ID;
     const election = await this.getElection(targetId);
     const { data, error } = await supabase
       .from('users')
       .select('department, level, role, status')
       .eq('role', 'student')
       .eq('status', 'approved');
     if (error) throw new Error(error.message);

     const counts: Record<string, number> = {};
     (data || []).forEach((u: any) => {
       if (election?.eligibleLevels && !election.eligibleLevels.includes('All') && (!u.level || !election.eligibleLevels.includes(u.level))) {
         return;
       }
       if (election?.eligibleDepartments && !election.eligibleDepartments.includes('All') && (!u.department || !election.eligibleDepartments.includes(u.department))) {
         return;
       }
       counts[u.department] = (counts[u.department] || 0) + 1;
     });
     return Object.entries(counts).map(([name, count]) => ({ name, count }));
  }

  async getVoterBreakdown(electionId?: string): Promise<{
      byLevel: {name: string, count: number}[],
      byDepartment: {name: string, count: number}[]
  }> {
      const targetId = electionId || DEFAULT_ELECTION_ID;
      const { data, error } = await supabase.rpc('get_election_voter_breakdown', {
        p_election_id: targetId
      });
      if (!error && data) {
        return {
          byLevel: Array.isArray(data.by_level) ? data.by_level : [],
          byDepartment: Array.isArray(data.by_department) ? data.by_department : []
        };
      }
      throw new Error(error?.message || 'Failed to compute election voter breakdown.');
  }

  private mapUser(u: any, appMetadata?: Record<string, any>): User {
    const resolvedRole = appMetadata?.role === 'admin' ? UserRole.ADMIN : (u.role as UserRole);
    return {
      id: u.id,
      authUserId: u.auth_user_id || u.id,
      fullName: u.full_name,
      matricNo: u.matric_no,
      email: u.email,
      department: u.department,
      level: u.level,
      role: resolvedRole,
      status: u.status as ApprovalStatus,
      passwordHash: '',
      idCardUrl: u.id_card_url,
      rejectionReason: u.rejection_reason,
      createdAt: typeof u.created_at === 'string' ? new Date(u.created_at).getTime() : Number(u.created_at || Date.now())
    };
  }

  private async logAudit(actorId: string, role: UserRole, type: string, details: string, targetId?: string, electionId?: string) {
    try {
      await supabase.from('audit_logs').insert({
        actor_id: actorId,
        actor_role: role,
        action_type: type,
        details: details,
        target_id: targetId,
        election_id: electionId || null,
        timestamp: Date.now()
      });
    } catch (e) {
      console.warn("Could not write audit log:", e);
    }
  }

  // --- OUTGOING EXECUTIVES ---
  async getOutgoingExecutives(): Promise<OutgoingExecutive[]> {
      const { data, error } = await supabase.from('outgoing_executives').select('*');
      if (error) {
          console.warn("outgoing_executives table fallback:", error);
          return seedExecutives;
      }
      return (data || []).map((e: any) => ({
          id: e.id,
          fullName: e.full_name,
          position: e.position,
          session: e.session,
          startDate: e.start_date,
          endDate: e.end_date,
          biography: e.biography,
          achievements: e.achievements,
          appreciationMessage: e.appreciation_message,
          quote: e.quote,
          profileImage: e.profile_image,
          status: e.status as ExecutiveStatus,
          createdAt: Number(e.created_at)
      }));
  }

  async addOutgoingExecutive(adminId: string, exec: Omit<OutgoingExecutive, 'id' | 'createdAt'>): Promise<OutgoingExecutive> {
      const payload = {
          full_name: exec.fullName,
          position: exec.position,
          session: exec.session,
          start_date: exec.startDate,
          end_date: exec.endDate,
          biography: exec.biography,
          achievements: exec.achievements,
          appreciation_message: exec.appreciationMessage,
          quote: exec.quote,
          profile_image: exec.profileImage,
          status: exec.status,
          created_at: Date.now()
      };
      const { data, error } = await supabase.from('outgoing_executives').insert(payload).select().single();
      if (error) {
          throw new Error('Database Error: Unable to add executive. ' + error.message);
      }
      this.logAudit(adminId, UserRole.ADMIN, 'add_executive', `Added executive ${exec.fullName}`);
      return { ...exec, id: data.id, createdAt: data.created_at };
  }

  async updateOutgoingExecutive(adminId: string, exec: OutgoingExecutive): Promise<OutgoingExecutive> {
      const payload = {
          full_name: exec.fullName,
          position: exec.position,
          session: exec.session,
          start_date: exec.startDate,
          end_date: exec.endDate,
          biography: exec.biography,
          achievements: exec.achievements,
          appreciation_message: exec.appreciationMessage,
          quote: exec.quote,
          profile_image: exec.profileImage,
          status: exec.status
      };
      const { error } = await supabase.from('outgoing_executives').update(payload).eq('id', exec.id);
      if (error) throw new Error(error.message);
      this.logAudit(adminId, UserRole.ADMIN, 'update_executive', `Updated executive ${exec.fullName}`);
      return exec;
  }

  async deleteOutgoingExecutive(adminId: string, execId: string): Promise<void> {
      await supabase.from('outgoing_executives').delete().eq('id', execId);
      this.logAudit(adminId, UserRole.ADMIN, 'delete_executive', `Deleted an executive record`);
  }
}

export const db = USE_MOCK_DB ? new MockDB() : new SupabaseDB();
