
import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, Candidate, Position, Vote, ElectionSettings, Aspirant, PaymentStatus, Election } from '../types';
import { db } from '../services/mockDb';
import { canSelectBallotPosition, getUnvotedSelections, hasVotedForPosition, loadStudentVoteState } from '../services/voteState';
import { getStudentAspirantRegistrationElections, getStudentVisibleElections, isElectionVotingEnabled } from '../services/aspirantRegistration';
import { ManifestoDisplay } from '../components/ManifestoDisplay';
import { Button } from '../components/Button';
import { jsPDF } from 'jspdf';

interface Props {
  user: User;
}

// Helper function to load images (Base64) with multiple fallback strategies
const loadImage = (url: string): Promise<string | null> => {
  return new Promise(async (resolve) => {
    // Strategy 1: AllOrigins Proxy
    const tryAllOrigins = () => new Promise<string>((res, rej) => {
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.src = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
        img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.drawImage(img, 0, 0);
                res(canvas.toDataURL("image/png"));
            } else rej("Canvas error");
        };
        img.onerror = () => rej("AllOrigins failed");
    });

    // Strategy 2: CORSProxy.io
    const tryCorsProxy = () => new Promise<string>((res, rej) => {
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.src = `https://corsproxy.io/?${encodeURIComponent(url)}`;
        img.onload = () => {
             const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.drawImage(img, 0, 0);
                res(canvas.toDataURL("image/png"));
            } else rej("Canvas error");
        };
        img.onerror = () => rej("CorsProxy failed");
    });

    // Strategy 3: Direct Load
    const tryDirect = () => new Promise<string>((res, rej) => {
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.src = url;
        img.onload = () => {
             const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.drawImage(img, 0, 0);
                res(canvas.toDataURL("image/png"));
            } else rej("Canvas error");
        };
        img.onerror = () => rej("Direct load failed");
    });

    try {
        const result = await tryAllOrigins();
        resolve(result);
    } catch (e) {
        try {
            const result2 = await tryCorsProxy();
            resolve(result2);
        } catch (e2) {
            try {
                const result3 = await tryDirect();
                resolve(result3);
            } catch (e3) {
                console.error("Image load failed:", url);
                resolve(null);
            }
        }
    }
  });
};

export const StudentDashboard: React.FC<Props> = ({ user }) => {
  const navigate = useNavigate();
  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>('');
  const [activeElection, setActiveElection] = useState<Election | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [myVotes, setMyVotes] = useState<Vote[]>([]);
  const [voteStateLoading, setVoteStateLoading] = useState(true);
  const [voteStateError, setVoteStateError] = useState<string | null>(null);
  const [voteStateElectionId, setVoteStateElectionId] = useState('');
  const [voteStateStudentId, setVoteStateStudentId] = useState('');
  const [voteStateRetry, setVoteStateRetry] = useState(0);
  const [serverEligibility, setServerEligibility] = useState<{ eligible: boolean; reason?: string } | null>(null);
  const [serverProgress, setServerProgress] = useState<{ positions: { position: string; voted: boolean }[]; completed: number; total: number } | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [myLiveVoteCount, setMyLiveVoteCount] = useState<number>(0);
  const [settings, setSettings] = useState<ElectionSettings | null>(null);
  const [candidatesLoading, setCandidatesLoading] = useState(true);
  const [candidateError, setCandidateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCandidates, setSelectedCandidates] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [myAspirantProfile, setMyAspirantProfile] = useState<Aspirant | null>(null);
  const [myAspirantApplications, setMyAspirantApplications] = useState<Aspirant[]>([]);
  const [aspirantApplicationsLoading, setAspirantApplicationsLoading] = useState(true);
  const [aspirantApplicationsError, setAspirantApplicationsError] = useState<string | null>(null);
  const [aspirantApplicationsRetry, setAspirantApplicationsRetry] = useState(0);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [lastVoteReceipts, setLastVoteReceipts] = useState<string[]>([]);
  const [receiptBase64, setReceiptBase64] = useState<string | null>(null);

  // Load elections on mount (never fabricate a default live election)
  useEffect(() => {
    let isMounted = true;
    db.getElections()
      .then((all) => {
        if (!isMounted) return;
        const studentVisibleElections = getStudentVisibleElections(all);
        setElections(studentVisibleElections);
        const target =
          studentVisibleElections.find((e) => e.status === 'live') ||
          studentVisibleElections.find((e) => e.status === 'scheduled') ||
          studentVisibleElections[0] ||
          null;
        if (target) {
          setSelectedElectionId(target.id);
          setActiveElection(target);
        } else {
          setSelectedElectionId('');
          setActiveElection(null);
          setCandidatesLoading(false);
          setLoading(false);
        }
      })
      .catch((e) => {
        console.warn('Could not load elections:', e);
        if (isMounted) {
          setCandidateError('Unable to load elections from the database.');
          setCandidatesLoading(false);
          setLoading(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    setAspirantApplicationsLoading(true);
    setAspirantApplicationsError(null);
    db.getMyAspirants(user.matricNo)
      .then((applications) => {
        if (isMounted) setMyAspirantApplications(applications);
      })
      .catch((error) => {
        console.error('Could not load student aspirant applications:', error);
        if (isMounted) {
          setMyAspirantApplications([]);
          setAspirantApplicationsError('We could not verify your existing aspirant applications. Registration is hidden until you retry.');
        }
      })
      .finally(() => { if (isMounted) setAspirantApplicationsLoading(false); });
    return () => { isMounted = false; };
  }, [user.matricNo, aspirantApplicationsRetry]);

  // Fetch election-scoped candidate ballot, settings, and student votes
  useEffect(() => {
    if (!selectedElectionId) return;
    let isMounted = true;
    setCandidatesLoading(true);
    setCandidateError(null);
    setSelectedCandidates({});
    setMyVotes([]);
    setMyAspirantProfile(null);
    setServerEligibility(null);
    setServerProgress(null);
    setEligibilityLoading(true);

    db.getMyElectionEligibility(user, selectedElectionId)
      .then((value) => { if (isMounted) setServerEligibility(value); })
      .catch((error) => {
        console.error('Election eligibility check failed:', error);
        if (isMounted) setServerEligibility({ eligible: false, reason: 'Unable to verify your eligibility right now. Please try again.' });
      })
      .finally(() => { if (isMounted) setEligibilityLoading(false); });

    db.getMyVotingProgress(user.id, selectedElectionId)
      .then((value) => { if (isMounted) setServerProgress(value); })
      .catch((error) => console.error('Voting progress load failed:', error));

    const targetElection = elections.find((e) => e.id === selectedElectionId) || null;
    setActiveElection(targetElection);

    const candidateFetch = db.getVotingCandidates
      ? db.getVotingCandidates(selectedElectionId)
      : db.getCandidates(selectedElectionId);
    candidateFetch
      .then((cands) => {
        if (!isMounted) return;
        setCandidates(cands as Candidate[]);
        setCandidatesLoading(false);
        setLoading(false);

      })
      .catch((err) => {
        console.error('Candidates load error:', err);
        if (isMounted) {
          setCandidateError(err?.message || 'Failed to load candidate ballot for this election.');
          setCandidatesLoading(false);
          setLoading(false);
        }
      });

    db.getPositions(selectedElectionId)
      .then((p) => {
        if (isMounted) setPositions(p);
      })
      .catch((e) => console.error('Positions background load error:', e));

    db.getElectionSettings(selectedElectionId)
      .then((s) => {
        if (isMounted) setSettings(s);
      })
      .catch((e) => console.error('Election settings background load error:', e));

    setVoteStateLoading(true);
    setVoteStateError(null);
    setVoteStateElectionId('');
    setVoteStateStudentId('');
    loadStudentVoteState((studentId, electionId) => db.getMyVotes(studentId, electionId), user.id, selectedElectionId)
      .then((v) => {
        if (isMounted) {
          setMyVotes(v);
          setVoteStateElectionId(selectedElectionId);
          setVoteStateStudentId(user.id);
        }
      })
      .catch((error) => {
        console.error('My votes load error:', error);
        if (isMounted) {
          setMyVotes([]);
          setVoteStateError('Your vote status could not be verified. Please retry before selecting or submitting a vote.');
        }
      })
      .finally(() => {
        if (isMounted) setVoteStateLoading(false);
      });

    if (db.getMyAspirantProfile) {
      db.getMyAspirantProfile(user.matricNo, selectedElectionId)
        .then((asp) => {
          if (isMounted) setMyAspirantProfile(asp);
        })
        .catch((e) => console.error('Aspirant profile background load error:', e));
    }

    return () => {
      isMounted = false;
    };
  }, [user.id, user.matricNo, selectedElectionId, elections, voteStateRetry]);

  const voteStateLoaded = Boolean(
    selectedElectionId &&
    voteStateElectionId === selectedElectionId &&
    voteStateStudentId === user.id &&
    !voteStateLoading &&
    !voteStateError
  );

  const normalizedUserMatric = user.matricNo?.toLowerCase().trim();
  const myCandidateProfile = candidates.find(
    (c) => c.matricNo?.toLowerCase().trim() === normalizedUserMatric
  );

  useEffect(() => {
    let isMounted = true;
    let intervalId: any = null;

    if (myCandidateProfile && selectedElectionId) {
      const fetchLiveCount = async () => {
        try {
          const count = await db.getMyCandidateVoteCount(user.matricNo, selectedElectionId);
          if (isMounted) setMyLiveVoteCount(count ?? 0);
        } catch (e) {
          console.error('Live count error', e);
        }
      };
      fetchLiveCount();
      intervalId = setInterval(fetchLiveCount, 5000);
    } else {
      setMyLiveVoteCount(0);
    }

    return () => {
      isMounted = false;
      if (intervalId) clearInterval(intervalId);
    };
  }, [myCandidateProfile?.id, selectedElectionId, user.matricNo]);

  const getPendingVotes = () => {
    return getUnvotedSelections(selectedCandidates, myVotes, selectedElectionId, voteStateLoaded);
  };

  const getVoterEligibility = (): { eligible: boolean; reason?: string } => {
    if (!activeElection) return { eligible: false, reason: 'No election selected.' };
    if (
      activeElection.eligibleLevels &&
      !activeElection.eligibleLevels.includes('All') &&
      (!user.level || !activeElection.eligibleLevels.includes(user.level))
    ) {
      return {
        eligible: false,
        reason: `Your level (${user.level || 'N/A'}) is not eligible for this election (${activeElection.eligibleLevels.join(', ')} only).`
      };
    }
    if (
      activeElection.eligibleDepartments &&
      !activeElection.eligibleDepartments.includes('All') &&
      (!user.department || !activeElection.eligibleDepartments.includes(user.department))
    ) {
      return {
        eligible: false,
        reason: `Your department (${user.department}) is not eligible for this election (${activeElection.eligibleDepartments.join(', ')} only).`
      };
    }
    return { eligible: true };
  };

  const eligibility = serverEligibility || getVoterEligibility();

  const isVotingOpen = () => {
    if (!activeElection || !settings || eligibilityLoading || !eligibility.eligible) return false;
    if (!isElectionVotingEnabled(activeElection, settings)) {
      return false;
    }
    const now = new Date();
    const start = new Date(settings.startDate || activeElection.startDate);
    const end = new Date(settings.endDate || activeElection.endDate);
    end.setHours(23, 59, 59, 999);
    return now >= start && now <= end;
  };

  const getStatusMessage = () => {
    if (!activeElection) return 'No election is currently available.';
    if (!eligibility.eligible) return eligibility.reason || 'You are not eligible to vote in this election.';
    if (!isElectionVotingEnabled(activeElection, settings)) {
      return `Election "${activeElection.title}" is currently ${activeElection.status.toUpperCase()} and not open for voting.`;
    }
    const now = new Date();
    const start = new Date(settings.startDate || activeElection.startDate);
    const end = new Date(settings.endDate || activeElection.endDate);
    end.setHours(23, 59, 59, 999);
    if (now < start) return `Voting has not started yet. Opens: ${settings.startDate || activeElection.startDate}`;
    if (now > end) return `Voting has ended. Closed: ${settings.endDate || activeElection.endDate}`;
    return '';
  };

  const handleInitiateVote = () => {
    if (!voteStateLoaded) {
      setVoteStateError('Your vote status could not be verified. Please retry before submitting a vote.');
      return;
    }
    const votesToCast = getPendingVotes();
    if (votesToCast.length === 0) {
      alert("Please select at least one candidate to vote for.");
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmVote = async () => {
    if (!voteStateLoaded) {
      setVoteStateError('Your vote status could not be verified. Please retry before submitting a vote.');
      setShowConfirmModal(false);
      return;
    }
    setShowConfirmModal(false);
    setSubmitting(true);
    const votesToCast = getPendingVotes();
    const successfulVotes: Vote[] = [];
    const errors: string[] = [];

    try {
        for (const [position, candidateId] of votesToCast) {
            try {
                const vote = await db.castVote(user.id, candidateId as string, position, selectedElectionId);
                successfulVotes.push(vote);
            } catch (err: any) {
                errors.push(`${position}: ${err.message}`);
            }
        }

        if (successfulVotes.length > 0) {
             setMyVotes(prev => [...prev, ...successfulVotes]);
             setLastVoteReceipts(successfulVotes.map(v => v.id));

             setVoteStateLoading(true);
             setVoteStateElectionId('');
             setVoteStateStudentId('');
             try {
               const refreshedVotes = await loadStudentVoteState(
                 (studentId, electionId) => db.getMyVotes(studentId, electionId),
                 user.id,
                 selectedElectionId
               );
               setMyVotes(refreshedVotes);
               setVoteStateElectionId(selectedElectionId);
               setVoteStateStudentId(user.id);
               setVoteStateError(null);
               setVoteStateLoading(false);
             } catch (error) {
               console.error('My votes refresh after submission failed:', error);
               setVoteStateElectionId('');
               setVoteStateStudentId('');
               setVoteStateError('Your vote was submitted, but vote status could not be refreshed. Retry verification before voting again.');
               setVoteStateLoading(false);
             }

             const remainingSelections = { ...selectedCandidates };
             votesToCast.forEach(([pos]) => {
                 if(successfulVotes.find(v => v.position === pos)) {
                     delete remainingSelections[pos];
                 }
             });
             setSelectedCandidates(remainingSelections);
             setShowSuccessModal(true);
        }

        if (errors.length > 0) {
            alert(`Note: Some votes failed to process:\n${errors.join('\n')}`);
        }

    } catch (err: any) {
        alert("An unexpected error occurred: " + err.message);
    } finally {
        setSubmitting(false);
    }
  };

  const handleConfirmPayment = async () => {
      if (!myAspirantProfile || !receiptBase64) return;
      try {
          setSubmitting(true);
          await db.markPaymentAsPending(myAspirantProfile.id, receiptBase64);
          setMyAspirantProfile({ ...myAspirantProfile, paymentStatus: PaymentStatus.PENDING, paymentReceiptUrl: receiptBase64 });
          setShowPaymentModal(false);
          alert("Payment confirmation sent. Please wait for admin approval.");
      } catch (e: any) {
          alert("Error: " + e.message);
      } finally {
          setSubmitting(false);
      }
  };

  // --- UPDATED PDF GENERATION ---
  const downloadReceipt = async () => {
      if (!myAspirantProfile) return;
      
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth();
      
      // Load QR Code only (No logos as requested)
      const qrData = `NACOS FORM\nName: ${myAspirantProfile.fullName}\nMatric: ${myAspirantProfile.matricNo}\nPos: ${myAspirantProfile.position}\nStatus: PAID\nPhone: ${myAspirantProfile.phone || 'N/A'}`;
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=100x100&data=${encodeURIComponent(qrData)}`;
      const qrImageData = await loadImage(qrUrl);
      
      // --- HEADER DESIGN (Green Theme) ---
      
      // Green Banner at Top
      doc.setFillColor(4, 120, 87); // Emerald 700 (#047857)
      doc.rect(0, 0, pageWidth, 40, 'F');
      
      // Text - White on Green
      doc.setFontSize(14);
      doc.setTextColor(255, 255, 255); 
      doc.setFont("helvetica", "bold");
      doc.text("NIGERIA ASSOCIATION OF COMPUTING STUDENTS", pageWidth / 2, 15, { align: "center" });
      
      doc.setFontSize(28);
      doc.text("NACOS", pageWidth / 2, 26, { align: "center" });

      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.text("THE FEDERAL POLYTECHNIC BIDA | P.M.B 55, BIDA NIGER STATE", pageWidth / 2, 34, { align: "center" });
      
      // Motto below banner
      doc.setTextColor(4, 120, 87); // Green text
      doc.setFontSize(8);
      doc.setFont("helvetica", "bolditalic");
      doc.text("MOTTO: TOWARDS ADVANCED TECHNOLOGY", pageWidth / 2, 45, { align: "center" });

      // Contact info (Black text)
      doc.setTextColor(60, 60, 60);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      
      // Left info
      doc.text("SECRETARIAT:", 15, 50);
      doc.text("Computer Science Department", 15, 54);
      
      // Right info
      doc.text("+2349046465408", pageWidth - 15, 50, { align: 'right' });
      doc.text("nacosfpb@gmail.com", pageWidth - 15, 54, { align: 'right' });

      // Green Line separator
      doc.setDrawColor(4, 120, 87);
      doc.setLineWidth(1);
      doc.line(15, 58, pageWidth - 15, 58);

      // -- FORM TITLE --
      doc.setFontSize(14);
      doc.setTextColor(0, 0, 0);
      doc.setFont("helvetica", "bold");
      doc.text("ELECTION CANDIDATE NOMINATION FORM", pageWidth / 2, 70, { align: "center" });
      
      // -- PASSPORT BOX --
      doc.setDrawColor(4, 120, 87); // Green border
      doc.setLineWidth(0.5);
      doc.rect(pageWidth - 55, 75, 40, 45); // Right aligned box
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text("PASSPORT", pageWidth - 35, 98, { align: "center" });
      
      // -- FIELDS --
      let y = 85;
      const lineHeight = 12;
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
      doc.setFont("helvetica", "normal");

      const addField = (label: string, value: string) => {
          doc.text(label, 20, y);
          // Green Underline
          doc.setDrawColor(4, 120, 87);
          doc.setLineWidth(0.1);
          doc.line(65, y + 1, 140, y + 1); 
          
          // Value in Bold
          doc.setFont("helvetica", "bold");
          doc.text(value.toUpperCase(), 67, y);
          doc.setFont("helvetica", "normal");
          y += lineHeight;
      };

      addField("FULLNAME:", myAspirantProfile.fullName);
      y += 2; 
      addField("MATRIC NUMBER:", myAspirantProfile.matricNo);
      addField("LEVEL:", myAspirantProfile.level || "");
      
      // Address Field
      doc.text("ADDRESS:", 20, y);
      doc.setDrawColor(4, 120, 87);
      doc.line(65, y + 1, 140, y + 1);
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.text((myAspirantProfile.address || "").toUpperCase(), 67, y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      y += lineHeight;

      addField("POSITION:", myAspirantProfile.position);
      addField("CGPA:", myAspirantProfile.cgpa);
      addField("PHONE NUMBER:", myAspirantProfile.phone || "");
      
      // Manual Fields
      y += 5;
      doc.text("GUARANTOR:", 20, y);
      doc.setDrawColor(0, 0, 0); // Black line for manual filling
      doc.setLineWidth(0.1);
      doc.line(65, y + 1, 140, y + 1);
      y += lineHeight;

      doc.text("GUARANTOR PHONE:", 20, y);
      doc.line(65, y + 1, 140, y + 1);
      
      y += 35;
      
      // -- SIGNATURES --
      doc.setFontSize(10);
      doc.line(20, y, 80, y);
      doc.text("Candidate Signature & Date", 20, y + 5);
      
      doc.line(120, y, 180, y);
      doc.text("Guarantor Signature & Date", 120, y + 5);

      // -- QR CODE --
      if (qrImageData) {
         doc.addImage(qrImageData, "PNG", 90, 240, 30, 30); 
      } else {
          doc.setDrawColor(0,0,0);
          doc.rect(90, 240, 30, 30);
          doc.setFontSize(8);
          doc.text("QR SCAN", 105, 255, { align: "center"});
      }

      // -- FOOTER INSTRUCTION --
      y = 280;
      doc.setFillColor(240, 253, 244); // Light Green background
      doc.rect(10, y - 5, pageWidth - 20, 15, 'F');
      
      doc.setFontSize(9);
      doc.setFont("helvetica", "bolditalic");
      doc.setTextColor(4, 120, 87);
      const note = "NOTE: After completing and signing this form, please photocopy and submit one copy to the Electoral Chairman's Office.";
      doc.text(note, pageWidth / 2, y, { align: "center" });

      doc.save("NACOS_Nomination_Form.pdf");
  };

  // Derive positions dynamically so candidate ballot renders immediately even if positions table is still loading
  const allPositionNames = Array.from(
    new Set([
      ...positions.map(p => p.name),
      ...candidates.map(c => c.position).filter(Boolean)
    ])
  );

  const groupedCandidates = allPositionNames.map(positionName => ({
    position: positionName,
    candidates: candidates.filter(c => c.position === positionName)
  }));

  const pendingCount = getPendingVotes().length;
  const votingOpen = isVotingOpen();
  const ballotSelectionEnabled = votingOpen && canSelectBallotPosition(voteStateLoaded);
  const aspirantRegistrationElections = aspirantApplicationsLoading || aspirantApplicationsError
    ? []
    : getStudentAspirantRegistrationElections(elections, myAspirantApplications);

  const aspirantPositionPrice = myAspirantProfile ? positions.find(p => p.name === myAspirantProfile.position)?.price || 0 : 0;

  if (candidatesLoading && candidates.length === 0) {
    return (
      <div className="p-12 text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600 mb-3"></div>
        <p className="text-gray-600 font-medium">Loading candidate ballot...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-32 relative">
      {candidateError && candidates.length === 0 && (
        <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-lg flex items-center justify-between">
          <p>{candidateError}</p>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>Retry</Button>
        </div>
      )}

      {voteStateError && (
        <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3" role="alert">
          <p>{voteStateError}</p>
          <Button size="sm" variant="outline" onClick={() => setVoteStateRetry((attempt) => attempt + 1)} disabled={voteStateLoading}>
            {voteStateLoading ? 'Checking...' : 'Retry vote status'}
          </Button>
        </div>
      )}
      {aspirantApplicationsError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3" role="alert">
          <p>{aspirantApplicationsError}</p>
          <Button size="sm" variant="outline" onClick={() => setAspirantApplicationsRetry((attempt) => attempt + 1)} disabled={aspirantApplicationsLoading}>
            {aspirantApplicationsLoading ? 'Checking...' : 'Retry applications check'}
          </Button>
        </div>
      )}
      {!voteStateError && voteStateLoading && (
        <p className="text-sm text-gray-600" role="status">Verifying your existing votes before enabling the ballot...</p>
      )}

      <div className="bg-white p-4 sm:p-6 rounded-lg shadow-sm border border-gray-200 flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Welcome, {user.fullName}</h1>
            <p className="text-xs sm:text-sm text-gray-500">Matric: {user.matricNo} • {user.department}</p>
        </div>
        <div className="sm:text-right">
             <span className="inline-flex items-center px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-emerald-100 text-emerald-800">
                Verified Voter
            </span>
        </div>
      </div>

      {aspirantRegistrationElections.length > 0 && (
        <section className="bg-gradient-to-r from-emerald-50 via-white to-teal-50 border border-emerald-200 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-xl bg-emerald-100 text-emerald-700 p-3" aria-hidden="true">
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l2.2 4.45L19 8.15l-3.5 3.4.83 4.8L12 14.08 7.67 16.35l.83-4.8L5 8.15l4.8-.7L12 3z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 20h10" />
              </svg>
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">Aspirant Registration</h2>
              <p className="mt-1 text-sm text-slate-600 max-w-2xl">
                Apply for an executive position in an election that is currently accepting nominations.
              </p>
              <p className="mt-2 text-xs font-medium text-emerald-800">
                {aspirantRegistrationElections.length === 1
                  ? 'Registration is open for 1 election.'
                  : `Registration is open for ${aspirantRegistrationElections.length} elections.`}
              </p>
            </div>
          </div>
          <Button onClick={() => navigate('/register-aspirant')} className="w-full md:w-auto shrink-0">
            Apply as an Aspirant
          </Button>
        </section>
      )}

      {/* ACTIVE ELECTION HEADER & SELECTOR BANNER */}
      <div className="bg-slate-900 text-white p-4 sm:p-5 rounded-2xl shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Election Ballot</span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
              activeElection?.status === 'live' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' :
              activeElection?.status === 'scheduled' ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30' :
              activeElection?.status === 'closed' ? 'bg-slate-700 text-slate-300 border border-slate-600' :
              activeElection?.status === 'archived' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30' :
              'bg-amber-500/20 text-amber-300 border border-amber-500/30'
            }`}>
              {activeElection?.status === 'live' && <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1"></span>}
              {activeElection?.status?.toUpperCase() || 'NO ELECTION'}
            </span>
            <span className="text-xs text-slate-400">
              Tenure: <strong className="text-white">{activeElection?.academicSession || activeElection?.session || '—'}</strong>
            </span>
          </div>
          <h2 className="text-lg font-bold text-white mt-1">
            {activeElection?.title || 'No Active Election Configured'}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {!activeElection
              ? 'No election records are currently available in the portal.'
              : activeElection.status === 'live' && activeElection.isVotingEnabled
                ? 'Official ballot is active. Select your preferred candidates below and submit your vote.'
                : `Voting is currently ${activeElection.status.toUpperCase()}. Schedule: ${activeElection.startDate} to ${activeElection.endDate}.`}
          </p>
        </div>

        {elections.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 whitespace-nowrap">Switch Election:</span>
            <select
              value={selectedElectionId}
              onChange={(e) => setSelectedElectionId(e.target.value)}
              className="bg-slate-800 text-white text-xs font-semibold px-3 py-2 rounded-xl border border-slate-700 outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
            >
              {elections.map((el) => (
                <option key={el.id} value={el.id}>
                  [{el.status.toUpperCase()}] {el.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ASPIRANT PORTAL SECTION */}
      {myAspirantProfile && (
          <div className="bg-white rounded-lg shadow-lg border border-purple-200 overflow-hidden">
              <div className="bg-purple-50 px-4 sm:px-6 py-3 sm:py-4 border-b border-purple-200 flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-purple-900">Aspirant Portal</h2>
                  <span className={`px-2 py-1 rounded text-xs font-bold uppercase w-fit ${
                      myAspirantProfile.status === 'approved' ? 'bg-green-100 text-green-800' : 
                      myAspirantProfile.status === 'rejected' ? 'bg-red-100 text-red-800' : 
                      'bg-yellow-100 text-yellow-800'
                  }`}>
                      Status: {myAspirantProfile.status}
                  </span>
              </div>
              <div className="p-4 sm:p-6">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                      <div>
                          <p className="text-sm text-gray-500">Position Applied For</p>
                          <p className="text-xl font-bold text-gray-900">{myAspirantProfile.position}</p>
                          <p className="text-sm text-gray-500 mt-2">Nomination Form Price: <span className="font-bold text-gray-900">₦{aspirantPositionPrice.toLocaleString()}</span></p>
                      </div>
                      
                      <div className="flex flex-col items-start md:items-center w-full md:w-auto">
                           {myAspirantProfile.paymentStatus === PaymentStatus.UNPAID && (
                               <Button onClick={() => setShowPaymentModal(true)} className="w-full md:w-auto">
                                   Purchase Nomination Form
                               </Button>
                           )}
                           
                           {myAspirantProfile.paymentStatus === PaymentStatus.PENDING && (
                               <div className="text-left md:text-center">
                                   <p className="text-yellow-600 font-bold mb-2">Payment Verification Pending</p>
                                   <p className="text-xs text-gray-500">Please wait for admin approval.</p>
                               </div>
                           )}

                           {myAspirantProfile.paymentStatus === PaymentStatus.PAID && (
                               <div className="text-left md:text-center space-y-2 w-full md:w-auto">
                                   <div className="flex items-center text-green-600 font-bold justify-start md:justify-center">
                                       <svg className="w-5 h-5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                                       Payment Verified
                                   </div>
                                   <Button variant="outline" size="sm" onClick={downloadReceipt} className="w-full md:w-auto">
                                       Download Receipt & Form
                                   </Button>
                               </div>
                           )}
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* CANDIDATE PERFORMANCE WIDGET (Only if approved) */}
      {myAspirantProfile?.status === 'approved' && (
          myCandidateProfile ? (
              <div className="bg-gradient-to-r from-purple-700 to-indigo-800 rounded-lg shadow-lg p-6 text-white relative overflow-hidden mt-6">
                  <div className="absolute top-0 right-0 -mt-4 -mr-4 w-24 h-24 bg-white opacity-10 rounded-full"></div>
                  <div className="relative z-10 flex justify-between items-center">
                      <div>
                          <p className="text-purple-200 font-bold uppercase text-xs tracking-wider">Campaign Performance</p>
                          <h2 className="text-2xl font-bold mt-1">{myCandidateProfile.position} Candidate</h2>
                          <p className="text-purple-100 text-sm mt-1">You are visible on the ballot.</p>
                      </div>
                      <div className="text-center">
                          <span className="block text-4xl font-extrabold">{myLiveVoteCount}</span>
                          <span className="text-xs text-purple-200 uppercase">Total Votes</span>
                      </div>
                  </div>
              </div>
          ) : (
              <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 mt-6 rounded shadow-sm">
                  <p className="text-yellow-700 font-bold">Candidate record not found</p>
                  <p className="text-yellow-600 text-sm">Your application is approved, but your candidate profile is not yet visible on the ballot. Please contact the administrator.</p>
              </div>
          )
      )}

      {/* VOTING SECTION */}
      {!votingOpen && (
          <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4">
             <div className="flex">
                <div className="flex-shrink-0">
                    <svg className="h-5 w-5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                </div>
                <div className="ml-3">
                    <p className="text-sm text-yellow-700">{getStatusMessage()}</p>
                    {serverProgress && <p className="mt-1 text-xs text-yellow-700">Voting progress: {serverProgress.completed} of {serverProgress.total} positions completed.</p>}
                </div>
            </div>
          </div>
      )}

      {groupedCandidates.map(group => {
        if (group.candidates.length === 0) return null;
        const voteForPosition = myVotes.find(v =>
          v.electionId === selectedElectionId && hasVotedForPosition([v], selectedElectionId, group.position)
        );
        const canSelectPosition = ballotSelectionEnabled && !voteForPosition;
        
        return (
          <div key={group.position} className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
             <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
              <h2 className="text-xl font-bold text-gray-900">{group.position}</h2>
              {voteForPosition && (
                 <span className="text-sm text-emerald-600 font-medium flex items-center">
                    <svg className="w-5 h-5 mr-1" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                    Voted
                 </span>
              )}
            </div>

            <div className="p-6">
               {voteForPosition ? (
                   <div className="text-center py-6 bg-emerald-50 rounded border border-emerald-100">
                        <p className="text-emerald-800 font-medium">You have voted for this position.</p>
                        <p className="text-xs text-emerald-600 mt-1">Receipt: {voteForPosition.id}</p>
                        <p className="text-xs text-emerald-600">Timestamp: {new Date(voteForPosition.timestamp).toLocaleString()}</p>
                   </div>
               ) : (
                <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {group.candidates.map(candidate => (
                    <div 
                        key={candidate.id} 
                        onClick={() => canSelectPosition && setSelectedCandidates(prev => ({ ...prev, [group.position]: candidate.id }))}
                        className={`border rounded-lg p-4 flex flex-col relative transition-all ${
                            canSelectPosition ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                        } ${
                            selectedCandidates[group.position] === candidate.id 
                            ? 'ring-2 ring-emerald-500 border-emerald-500 bg-emerald-50 shadow-md' 
                            : 'border-gray-200 hover:border-emerald-300 hover:shadow-sm'
                        }`}
                    >
                        <div className="flex items-start space-x-4">
                            <img src={candidate.photoUrl} alt={candidate.name} className="w-16 h-16 rounded-full object-cover bg-gray-200" />
                            <div>
                                <h3 className="font-bold text-gray-900 flex items-center">
                                    {candidate.name}
                                    {candidate.matricNo === user.matricNo && (
                                        <span className="ml-2 px-1.5 py-0.5 bg-purple-100 text-purple-700 text-[10px] rounded uppercase font-bold">You</span>
                                    )}
                                </h3>
                                <p className="text-xs text-gray-500">{candidate.department}</p>
                            </div>
                        </div>
                        
                        <div className="mt-4 flex-1">
                            <ManifestoDisplay manifesto={candidate.manifesto} />
                        </div>

                        <div className="mt-4 pt-4 border-t border-gray-100 pointer-events-none">
                            <label className="flex items-center space-x-2 w-full">
                                <input 
                                    type="radio" 
                                    name={`vote-${group.position}`} 
                                    value={candidate.id}
                                    checked={selectedCandidates[group.position] === candidate.id}
                                    readOnly
                                    disabled={!canSelectPosition}
                                    className="focus:ring-emerald-500 h-4 w-4 text-emerald-600 border-gray-300 disabled:text-gray-400"
                                />
                                <span className="text-sm font-medium text-gray-900">Select Candidate</span>
                            </label>
                        </div>
                    </div>
                    ))}
                </div>
               )}
            </div>
          </div>
        );
      })}

      {/* Fixed Bottom Bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] z-30">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center px-4 sm:px-6 lg:px-8 gap-4">
            <div className="flex flex-col text-center sm:text-left">
                <span className="text-gray-900 font-bold text-lg">Your Ballot</span>
                <span className="text-sm text-gray-500">
                    {pendingCount} candidate{pendingCount !== 1 ? 's' : ''} selected
                </span>
            </div>
            <Button 
                onClick={handleInitiateVote} 
                disabled={pendingCount === 0 || submitting || !votingOpen || !voteStateLoaded}
                className="w-full sm:w-auto px-12 py-3 text-lg shadow-md font-semibold"
            >
                {submitting ? 'Submitting...' : !voteStateLoaded ? (voteStateLoading ? 'Checking Vote Status...' : 'Vote Status Unavailable') : !votingOpen ? 'Voting Closed' : 'Cast Votes'}
            </Button>
        </div>
      </div>

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true">
             <div className="flex items-center justify-center min-h-screen p-3 sm:p-4 text-center">
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity" onClick={() => setShowPaymentModal(false)}></div>
                <div className="inline-block bg-white rounded-xl text-left overflow-hidden shadow-xl transform transition-all max-w-lg w-full max-h-[90vh] flex flex-col z-10">
                    <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 overflow-y-auto">
                        <h3 className="text-lg font-bold text-gray-900 mb-4 border-b pb-2">Purchase Nomination Form</h3>
                        <p className="text-sm text-gray-600 mb-4">Please make a transfer of <span className="font-bold text-lg text-emerald-600">₦{aspirantPositionPrice.toLocaleString()}</span> to the account below:</p>
                        
                        <div className="bg-gray-100 p-4 rounded-lg mb-6 text-center space-y-1 border border-gray-200">
                            <p className="text-xs sm:text-sm text-gray-500 uppercase">Bank Name</p>
                            <p className="font-bold text-base sm:text-lg">Moniepoint</p>
                            
                            <p className="text-xs sm:text-sm text-gray-500 uppercase mt-2">Account Number</p>
                            <p className="font-mono text-xl sm:text-2xl font-bold tracking-widest text-emerald-700 bg-white inline-block px-3 py-1 rounded border border-gray-300">5449087183</p>
                            
                            <p className="text-xs sm:text-sm text-gray-500 uppercase mt-2">Account Name</p>
                            <p className="font-bold text-base sm:text-lg">Abdulwasiu Abubakar</p>
                        </div>
                        
                        <div className="bg-yellow-50 p-3 rounded-lg text-xs sm:text-sm text-yellow-800 mb-4">
                            <strong>Note:</strong> After transfer, please upload your payment receipt below and click "I have made payment". Admin approval is required before your form is valid.
                        </div>

                        <div className="mb-4">
                            <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-1">Payment Receipt / Proof</label>
                            <input 
                                type="file" 
                                accept="image/*"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                        const reader = new FileReader();
                                        reader.onloadend = () => {
                                            const base64String = reader.result as string;
                                            setReceiptBase64(base64String);
                                        };
                                        reader.readAsDataURL(file);
                                    }
                                }}
                                className="w-full text-xs sm:text-sm text-gray-500 file:mr-2 sm:file:mr-4 file:py-2 file:px-3 sm:file:px-4 file:rounded file:border-0 file:text-xs sm:file:text-sm file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100"
                            />
                            {receiptBase64 && (
                                <div className="mt-2 text-xs sm:text-sm text-emerald-600">Receipt image attached securely.</div>
                            )}
                        </div>
                    </div>
                    <div className="bg-gray-50 px-4 py-3 sm:px-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-gray-100">
                        <Button variant="outline" onClick={() => setShowPaymentModal(false)} className="w-full sm:w-auto">Cancel</Button>
                        <Button onClick={handleConfirmPayment} disabled={!receiptBase64} className="w-full sm:w-auto" isLoading={submitting}>I have made the payment</Button>
                    </div>
                </div>
             </div>
        </div>
      )}

      {/* Confirmation & Success Modals */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true">
            <div className="flex items-center justify-center min-h-screen p-3 sm:p-4 text-center">
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity" onClick={() => setShowConfirmModal(false)}></div>
                <div className="inline-block bg-white rounded-xl text-left overflow-hidden shadow-xl transform transition-all max-w-lg w-full max-h-[90vh] flex flex-col z-10">
                    <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 overflow-y-auto">
                        <div className="sm:flex sm:items-start">
                            <div className="mx-auto flex-shrink-0 flex items-center justify-center h-12 w-12 rounded-full bg-emerald-100 sm:mx-0 sm:h-10 sm:w-10">
                                <svg className="h-6 w-6 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            </div>
                            <div className="mt-3 text-center sm:mt-0 sm:ml-4 sm:text-left w-full">
                                <h3 className="text-lg leading-6 font-medium text-gray-900">Confirm Your Vote</h3>
                                <div className="mt-2">
                                    <p className="text-sm text-gray-500 mb-4">You are about to cast votes for the following candidates. This action cannot be undone.</p>
                                    <ul className="bg-gray-50 rounded-lg p-3 text-sm space-y-2 max-h-48 overflow-y-auto">
                                        {getPendingVotes().map(([pos, cId]) => {
                                             const cand = candidates.find(c => c.id === cId);
                                             return (
                                                 <li key={pos} className="flex justify-between items-center text-xs sm:text-sm">
                                                     <span className="font-semibold text-gray-700">{pos}:</span>
                                                     <span className="text-gray-900 font-medium">{cand?.name}</span>
                                                 </li>
                                             );
                                         })}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="bg-gray-50 px-4 py-3 sm:px-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-gray-100">
                        <Button variant="outline" onClick={() => setShowConfirmModal(false)} className="w-full sm:w-auto">Cancel</Button>
                        <Button onClick={handleConfirmVote} className="w-full sm:w-auto">Confirm Vote</Button>
                    </div>
                </div>
            </div>
        </div>
      )}

      {/* Success Modal */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true">
            <div className="flex items-center justify-center min-h-screen p-3 sm:p-4 text-center">
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity"></div>
                <div className="inline-block bg-white rounded-xl text-left overflow-hidden shadow-xl transform transition-all max-w-lg w-full max-h-[90vh] flex flex-col z-10">
                    <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 overflow-y-auto">
                         <div className="mx-auto flex-shrink-0 flex items-center justify-center h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-emerald-100 mb-4">
                            <svg className="h-8 w-8 sm:h-10 sm:w-10 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                            </svg>
                        </div>
                        <h3 className="text-center text-lg sm:text-xl leading-6 font-bold text-gray-900">Vote Cast Successfully!</h3>
                        <p className="text-center text-xs sm:text-sm text-gray-500 mt-2">Your vote has been securely recorded on the blockchain ledger.</p>
                        
                        <div className="mt-4 bg-gray-50 p-3 rounded-lg text-center">
                            <p className="text-xs text-gray-500 uppercase font-semibold">Transaction Receipts</p>
                            <div className="mt-1 text-xs text-gray-600 font-mono space-y-1 max-h-32 overflow-y-auto">
                                {lastVoteReceipts.map(id => <div key={id} className="break-all">{id}</div>)}
                            </div>
                        </div>
                    </div>
                    <div className="bg-gray-50 px-4 py-3 sm:px-6 flex justify-center border-t border-gray-100">
                        <Button onClick={() => setShowSuccessModal(false)} className="w-full sm:w-auto">Close & View Dashboard</Button>
                    </div>
                </div>
            </div>
        </div>
      )}
    </div>
  );
};
