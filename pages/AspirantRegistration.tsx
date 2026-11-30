
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { db } from '../services/mockDb';
import { Election, Position, User } from '../types';
import {
  getStudentAspirantRegistrationElections,
  getEligibleAspirantPositions,
  hasAspirantApplicationForElection,
  isAspirantRegistrationAvailable,
} from '../services/aspirantRegistration';

interface Props {
  user: User;
}

export const AspirantRegistration: React.FC<Props> = ({ user }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [electionsLoading, setElectionsLoading] = useState(true);
  
  // Data
  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>('');
  const [positions, setPositions] = useState<Position[]>([]);

  // Images
  const [passportPreview, setPassportPreview] = useState<string | null>(null);
  const [resultPreview, setResultPreview] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    position: '',
    cgpa: '',
    manifesto: '',
    address: '',
    phone: ''
  });

  useEffect(() => {
    let active = true;
    const fetchData = async () => {
      setElectionsLoading(true);
      try {
        const [allElections, applications] = await Promise.all([
          db.getElections(),
          db.getMyAspirants(user.matricNo),
        ]);
        if (!active) return;
        const openElections = getStudentAspirantRegistrationElections(allElections, applications);
        setElections(openElections);
        const preferredElection = openElections.find((e) => e.status === 'live') || openElections[0] || null;
        if (!preferredElection) {
          setSelectedElectionId('');
          setPositions([]);
          return;
        }

        setSelectedElectionId(preferredElection.id);
        const eligiblePositions = getEligibleAspirantPositions(
          await db.getPositions(preferredElection.id),
          user.level,
        );
        if (!active) return;
        setPositions(eligiblePositions);
        setFormData((prev) => ({ ...prev, position: eligiblePositions[0]?.name || '' }));
      } catch (loadError) {
        console.error('Failed to load aspirant registration options:', loadError);
        if (active) setError('Unable to load currently open aspirant elections. Please return to the dashboard and try again.');
      } finally {
        if (active) setElectionsLoading(false);
      }
    };
    void fetchData();
    return () => { active = false; };
  }, [user.level, user.matricNo]);

  const handleElectionChange = async (electionId: string) => {
    const election = elections.find((item) => item.id === electionId);
    if (!isAspirantRegistrationAvailable(election)) {
      setSelectedElectionId('');
      setPositions([]);
      setFormData((prev) => ({ ...prev, position: '' }));
      return;
    }
    setSelectedElectionId(electionId);
    setPositions([]);
    setFormData(prev => ({ ...prev, position: '' }));
    if (!electionId) {
      setPositions([]);
      return;
    }
    try {
      const p = await db.getPositions(electionId);
      const eligiblePositions = getEligibleAspirantPositions(p, user.level);
      setPositions(eligiblePositions);
      setFormData(prev => ({ ...prev, position: eligiblePositions[0]?.name || '' }));
    } catch (positionError) {
      console.error('Failed to load eligible positions:', positionError);
      setError('Unable to load positions for the selected election. Please select it again.');
    }
  };

  // Reuse compression logic
  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 500;
          const MAX_HEIGHT = 500;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.5);
          resolve(dataUrl);
        };
        img.onerror = (err) => reject(err);
      };
      reader.onerror = (err) => reject(err);
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'passport' | 'result') => {
      const file = e.target.files?.[0];
      if (file) {
          try {
              const compressed = await compressImage(file);
              if (type === 'passport') setPassportPreview(compressed);
              else setResultPreview(compressed);
          } catch (err) {
              alert("Error processing image");
          }
      }
  };

  const selectedElection = elections.find((e) => e.id === selectedElectionId) || null;
  const registrationClosed = !isAspirantRegistrationAvailable(selectedElection);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (registrationClosed) {
        setError("Aspirant nominations are closed for the selected election.");
        return;
    }
    const cgpa = Number(formData.cgpa);
    if (!formData.cgpa.trim() || !Number.isFinite(cgpa) || cgpa < 0 || cgpa > 5) {
        setError('Enter a valid CGPA between 0.00 and 5.00.');
        return;
    }
    if (!positions.some((position) => position.name === formData.position)) {
        setError('Select a position available to your level in this election.');
        return;
    }
    if (!passportPreview || !resultPreview) {
        setError("Both Passport and Result document are required.");
        return;
    }
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    
    try {
        const latestApplications = await db.getMyAspirants(user.matricNo);
        if (hasAspirantApplicationForElection(latestApplications, selectedElectionId)) {
            setElections((current) => current.filter((election) => election.id !== selectedElectionId));
            setSelectedElectionId('');
            setPositions([]);
            setFormData((prev) => ({ ...prev, position: '' }));
            setError('You already have an application for this election. A student may submit only one application per election.');
            return;
        }
        const latestElection = await db.getElection(selectedElectionId);
        if (!isAspirantRegistrationAvailable(latestElection)) {
            const refreshedElections = getStudentAspirantRegistrationElections(await db.getElections(), latestApplications);
            setElections(refreshedElections);
            const nextElection = refreshedElections[0] || null;
            setSelectedElectionId(nextElection?.id || '');
            const nextPositions = nextElection
              ? getEligibleAspirantPositions(await db.getPositions(nextElection.id), user.level)
              : [];
            setPositions(nextPositions);
            setFormData((prev) => ({ ...prev, position: nextPositions[0]?.name || '' }));
            setError('Registration for this election is no longer open. Select another eligible election if available.');
            return;
        }

        const latestPositions = getEligibleAspirantPositions(
          await db.getPositions(selectedElectionId),
          user.level,
        );
        if (!latestPositions.some((position) => position.name === formData.position)) {
            setPositions(latestPositions);
            setFormData((prev) => ({ ...prev, position: latestPositions[0]?.name || '' }));
            setError('The selected position is no longer available to your level. Choose an available position and try again.');
            return;
        }

        await db.registerAspirant({
            fullName: user.fullName,
            matricNo: user.matricNo,
            department: user.department,
            level: user.level || 'Unknown', 
            position: formData.position,
            cgpa: formData.cgpa,
            manifesto: formData.manifesto,
            passportUrl: passportPreview,
            resultUrl: resultPreview,
            address: formData.address,
            phone: formData.phone
        }, selectedElectionId);
        setSuccessMsg("Aspirant application submitted! Redirecting to your dashboard...");
        setTimeout(() => navigate('/dashboard'), 1200);
    } catch (err: any) {
        setError(err.message || "Submission failed");
    } finally {
        setLoading(false);
    }
  };

  if (electionsLoading) {
    return (
      <div className="max-w-3xl mx-auto py-16 px-4 text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600 mb-3" />
        <p className="text-slate-600">Checking elections accepting nominations...</p>
      </div>
    );
  }

  if (!selectedElection || registrationClosed) {
    return (
      <div className="max-w-3xl mx-auto py-10 sm:py-16 px-4">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 text-center">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Aspirant Registration</h1>
          <p className="mt-3 text-sm sm:text-base text-slate-600">
            {error || 'There are no scheduled or live elections currently accepting aspirant applications.'}
          </p>
          <Button className="mt-6 w-full sm:w-auto" onClick={() => navigate('/dashboard')}>
            Return to Student Dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-6 sm:py-10 px-3 sm:px-4">
        <div className="bg-white rounded-xl shadow-lg overflow-hidden flex flex-col md:flex-row">
            <div className="md:w-3/5 p-4 sm:p-6 md:p-8 border-r border-gray-100">
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1 sm:mb-2">Aspirant Registration</h2>
                <p className="text-xs sm:text-sm text-gray-500 mb-4 sm:mb-6">Apply to contest for an executive position.</p>

                {error && <div className="bg-red-50 text-red-700 p-3 rounded-lg mb-4 text-xs sm:text-sm">{error}</div>}
                {successMsg && <div className="bg-emerald-50 text-emerald-800 p-3 rounded-lg mb-4 text-xs sm:text-sm">{successMsg}</div>}

                <div className="bg-blue-50 p-3 sm:p-4 rounded-xl mb-6 border border-blue-100">
                    <p className="text-[10px] sm:text-xs text-blue-500 uppercase font-bold mb-1">Applicant Profile</p>
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-2">
                        <div>
                            <p className="font-bold text-blue-900 text-base sm:text-lg">{user.fullName}</p>
                            <p className="text-blue-700 text-xs sm:text-sm">{user.matricNo}</p>
                        </div>
                        <div className="sm:text-right text-xs sm:text-sm text-blue-600">
                            <p>{user.department}</p>
                            <p>{user.level}</p>
                        </div>
                    </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs sm:text-sm font-medium text-gray-700">Select Election</label>
                        <select
                            className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-sm"
                            value={selectedElectionId}
                            onChange={(e) => handleElectionChange(e.target.value)}
                        >
                            {elections.map((el) => (
                                <option key={el.id} value={el.id}>
                                    {el.title} ({el.academicSession || el.session}) - [{el.status.toUpperCase()}]
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                        <div>
                            <label className="block text-xs sm:text-sm font-medium text-gray-700">Position</label>
                            <p className="mt-1 text-xs text-slate-500">Choose one position for this application.</p>
                            <select required className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-sm" value={formData.position} onChange={e => setFormData({...formData, position: e.target.value})}>
                                <option value="">Select an eligible position</option>
                                {positions.map(position => <option key={position.name} value={position.name}>{position.name}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs sm:text-sm font-medium text-gray-700">CGPA</label>
                            <input required type="number" min="0" max="5" step="0.01" placeholder="e.g. 3.50" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.cgpa} onChange={e => setFormData({...formData, cgpa: e.target.value})} />
                        </div>
                    </div>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                        <div>
                            <label className="block text-xs sm:text-sm font-medium text-gray-700">Phone Number</label>
                            <input required type="text" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} placeholder="080..." />
                        </div>
                        <div>
                            <label className="block text-xs sm:text-sm font-medium text-gray-700">Address</label>
                            <input required type="text" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} placeholder="Residential Address" />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs sm:text-sm font-medium text-gray-700">Manifesto</label>
                        <textarea required rows={5} className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.manifesto} onChange={e => setFormData({...formData, manifesto: e.target.value})} placeholder="State your vision..."></textarea>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 pt-2">
                        <div>
                             <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-1">Passport Photo</label>
                             <div className="border-2 border-dashed border-gray-300 rounded-lg p-3 sm:p-4 text-center hover:bg-gray-50 bg-white min-h-[110px] flex items-center justify-center">
                                 {passportPreview ? (
                                     <div className="relative">
                                         <img src={passportPreview} className="h-28 mx-auto object-cover rounded" />
                                         <button type="button" onClick={() => setPassportPreview(null)} className="text-xs text-red-600 underline mt-1 block">Remove</button>
                                     </div>
                                 ) : (
                                     <label className="cursor-pointer block w-full py-2">
                                         <span className="text-emerald-600 text-xs sm:text-sm font-medium">Upload Photo</span>
                                         <input type="file" className="hidden" accept="image/*" onChange={(e) => handleImageUpload(e, 'passport')} />
                                     </label>
                                 )}
                             </div>
                        </div>
                        <div>
                             <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-1">Result Document (Proof)</label>
                             <div className="border-2 border-dashed border-gray-300 rounded-lg p-3 sm:p-4 text-center hover:bg-gray-50 bg-white min-h-[110px] flex items-center justify-center">
                                 {resultPreview ? (
                                     <div className="relative">
                                         <img src={resultPreview} className="h-28 mx-auto object-contain" />
                                         <button type="button" onClick={() => setResultPreview(null)} className="text-xs text-red-600 underline mt-1 block">Remove</button>
                                     </div>
                                 ) : (
                                     <label className="cursor-pointer block w-full py-2">
                                         <span className="text-emerald-600 text-xs sm:text-sm font-medium">Upload Result</span>
                                         <input type="file" className="hidden" accept="image/*" onChange={(e) => handleImageUpload(e, 'result')} />
                                     </label>
                                 )}
                             </div>
                        </div>
                    </div>

                    <Button type="submit" className="w-full mt-4" isLoading={loading}>Submit Application</Button>
                </form>
            </div>

            {/* Side Info */}
            <div className="md:w-2/5 bg-emerald-900 text-emerald-100 p-6 sm:p-8 flex flex-col justify-center border-t md:border-t-0 md:border-l border-emerald-800">
                <h3 className="text-2xl font-bold text-white mb-6">Guidelines</h3>
                <ul className="space-y-4">
                    <li className="flex items-start">
                        <span className="h-6 w-6 rounded-full bg-emerald-700 flex items-center justify-center mr-3 text-sm">1</span>
                        <span>Your application is linked to your student account: <strong>{user.matricNo}</strong>.</span>
                    </li>
                    <li className="flex items-start">
                        <span className="h-6 w-6 rounded-full bg-emerald-700 flex items-center justify-center mr-3 text-sm">2</span>
                        <span>Recommended minimum CGPA: <strong>{selectedElection.minCgpaRequirement || '2.50'}</strong>.</span>
                    </li>
                    <li className="flex items-start">
                        <span className="h-6 w-6 rounded-full bg-emerald-700 flex items-center justify-center mr-3 text-sm">3</span>
                        <span>Upload a clear passport photograph (Official wear recommended).</span>
                    </li>
                    <li className="flex items-start">
                        <span className="h-6 w-6 rounded-full bg-emerald-700 flex items-center justify-center mr-3 text-sm">4</span>
                        <span>Once approved, you will appear on the ballot and can track your votes in your dashboard.</span>
                    </li>
                </ul>
            </div>
        </div>
    </div>
  );
};
