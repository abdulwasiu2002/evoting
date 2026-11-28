
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { db } from '../services/mockDb';
import { Position, Election } from '../types';

export const RegisterAspirant: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  
  // Lists
  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>('');
  const [positions, setPositions] = useState<Position[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const LEVELS = ['ND I', 'ND II', 'HND I', 'HND II'];

  // Images
  const [passportPreview, setPassportPreview] = useState<string | null>(null);
  const [resultPreview, setResultPreview] = useState<string | null>(null);

  // Password Visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    matricNo: '',
    email: '',
    department: '',
    level: 'ND I',
    password: '',
    confirmPassword: '',
    position: '',
    cgpa: '',
    manifesto: '',
    address: '',
    phone: ''
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [elList, d] = await Promise.all([db.getElections(), db.getDepartments()]);
        setElections(elList);
        setDepartments(d);
        if (d.length > 0) setFormData(prev => ({ ...prev, department: d[0] }));

        const openElections = elList.filter(
          (e) => e.aspirantRegistrationOpen !== false && e.status !== 'closed' && e.status !== 'archived'
        );
        const active =
          openElections.find((e) => e.status === 'live') ||
          openElections.find((e) => e.status === 'scheduled') ||
          openElections[0] ||
          elList[0] ||
          null;

        if (active) {
          setSelectedElectionId(active.id);
          const p = await db.getPositions(active.id);
          setPositions(p);
          if (p.length > 0) setFormData(prev => ({ ...prev, position: p[0].name }));
        } else {
          setSelectedElectionId('');
          setPositions([]);
        }
      } catch (e: any) {
        console.error(e);
        setError(e?.message || 'Failed to load elections.');
      }
    };
    fetchData();
  }, []);

  const handleElectionChange = async (electionId: string) => {
    setSelectedElectionId(electionId);
    setFormData(prev => ({ ...prev, position: '' }));
    if (!electionId) {
      setPositions([]);
      return;
    }
    try {
      const p = await db.getPositions(electionId);
      setPositions(p);
      if (p.length > 0) {
        setFormData(prev => ({ ...prev, position: p[0].name }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Compression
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
  const registrationClosed =
    !selectedElection ||
    selectedElection.aspirantRegistrationOpen === false ||
    selectedElection.status === 'closed' ||
    selectedElection.status === 'archived';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (registrationClosed) {
      setError('Aspirant nominations are currently closed for the selected election.');
      return;
    }
    if (!formData.email.trim() || !formData.email.includes('@')) {
      setError('A valid email address is required.');
      return;
    }
    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (formData.password !== formData.confirmPassword) {
        setError("Passwords do not match");
        return;
    }
    if (!passportPreview || !resultPreview) {
        setError("Both Passport and Result document are required.");
        return;
    }
    if (!formData.position) {
        setError("Please select a position to contest.");
        return;
    }
    
    setLoading(true);
    
    try {
        await db.registerAspirantUser({
            fullName: formData.fullName,
            matricNo: formData.matricNo,
            email: formData.email.trim().toLowerCase(),
            department: formData.department,
            level: formData.level,
            passwordHash: formData.password,
            idCardUrl: passportPreview,
            position: formData.position,
            cgpa: formData.cgpa,
            manifesto: formData.manifesto,
            passportUrl: passportPreview,
            resultUrl: resultPreview,
            address: formData.address,
            phone: formData.phone
        }, selectedElectionId);

        setSuccessMsg("Application submitted! Please confirm your email (if required) and log in to your dashboard after admin approval to upload your nomination form receipt.");
    } catch (err: any) {
        setError(err.message || "Submission failed");
    } finally {
        setLoading(false);
    }
  };

  const selectedPosPrice = positions.find(p => p.name === formData.position)?.price || 0;

  return (
    <div className="max-w-5xl mx-auto py-6 sm:py-10 px-3 sm:px-4">
        <div className="bg-white rounded-xl shadow-lg overflow-hidden flex flex-col md:flex-row border border-purple-100">
            <div className="md:w-3/5 p-4 sm:p-6 md:p-8 border-r border-gray-100">
                <div onClick={() => navigate('/')} className="mb-4 flex items-center text-sm text-gray-500 cursor-pointer hover:text-emerald-600 transition-colors">
                     <svg className="w-4 h-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                     Back to Home
                </div>

                <div className="mb-6">
                    <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Aspirant Registration</h2>
                    <p className="text-xs sm:text-sm text-gray-500">Create an account and apply for an executive position.</p>
                </div>

                {error && <div className="bg-red-50 text-red-700 p-3 rounded-lg mb-4 text-xs sm:text-sm break-words">{error}</div>}
                {successMsg && (
                  <div className="bg-emerald-50 text-emerald-800 p-4 rounded-lg mb-4 text-xs sm:text-sm border border-emerald-200 space-y-2">
                    <p className="font-semibold">{successMsg}</p>
                    <Button type="button" size="sm" onClick={() => navigate('/login')}>
                      Go to Login
                    </Button>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-6">
                    
                    {/* Election Selection Banner */}
                    <div className="bg-purple-50 p-3 sm:p-4 rounded-xl border border-purple-200">
                        <label className="block text-xs font-bold text-purple-900 uppercase tracking-wide mb-1">
                            Select Election / Tenure Cohort
                        </label>
                        {elections.length === 0 ? (
                          <p className="text-xs text-rose-700 font-semibold py-2">
                            No elections are currently available for aspirant nominations.
                          </p>
                        ) : (
                          <select
                              value={selectedElectionId}
                              onChange={(e) => handleElectionChange(e.target.value)}
                              className="w-full bg-white border border-purple-300 rounded-lg px-3 py-2 text-xs font-semibold text-purple-950 focus:ring-2 focus:ring-purple-500 outline-none"
                          >
                              {elections.map((el) => (
                                  <option key={el.id} value={el.id}>
                                      {el.title} ({el.academicSession || el.session}) - [{el.status.toUpperCase()}]
                                  </option>
                              ))}
                          </select>
                        )}
                        {selectedElection && registrationClosed ? (
                          <p className="text-[11px] text-rose-700 font-semibold mt-1">
                            Aspirant registration is closed for this election ({selectedElection.status.toUpperCase()}).
                          </p>
                        ) : (
                          <p className="text-[11px] text-purple-700 mt-1">
                              Your candidacy application and nomination form will be scoped to this election.
                          </p>
                        )}
                    </div>

                    {/* Section 1: Account Details */}
                    <div className="bg-gray-50 p-3 sm:p-4 rounded-xl border border-gray-200">
                        <h3 className="text-xs sm:text-sm font-bold text-gray-700 uppercase mb-3 border-b pb-2">1. Personal & Login Details</h3>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-xs sm:text-sm font-medium text-gray-700">Full Name</label>
                                <input required type="text" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.fullName} onChange={e => setFormData({...formData, fullName: e.target.value})} />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Matric Number</label>
                                    <input required type="text" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.matricNo} onChange={e => setFormData({...formData, matricNo: e.target.value})} />
                                </div>
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Email Address</label>
                                    <input required type="email" placeholder="student@example.com" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Level</label>
                                    <select className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-sm" value={formData.level} onChange={e => setFormData({...formData, level: e.target.value})}>
                                        {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Department</label>
                                    <select className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-sm" value={formData.department} onChange={e => setFormData({...formData, department: e.target.value})}>
                                        {departments.map(d => <option key={d} value={d}>{d}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Phone Number</label>
                                    <input required type="text" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} placeholder="e.g. 08012345678" />
                                </div>
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Address</label>
                                    <input required type="text" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} placeholder="Your residential address" />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div className="relative">
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Password</label>
                                    <div className="mt-1 relative rounded-md shadow-sm">
                                        <input 
                                            required 
                                            type={showPassword ? "text" : "password"} 
                                            className="block w-full border border-gray-300 rounded-lg py-2 px-3 pr-10 text-sm focus:ring-emerald-500 focus:border-emerald-500" 
                                            value={formData.password} 
                                            onChange={e => setFormData({...formData, password: e.target.value})} 
                                        />
                                        <button
                                            type="button"
                                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 min-h-[44px] min-w-[44px] justify-center"
                                            onClick={() => setShowPassword(!showPassword)}
                                        >
                                            {showPassword ? (
                                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                                                </svg>
                                            ) : (
                                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                                </svg>
                                            )}
                                        </button>
                                    </div>
                                </div>
                                <div className="relative">
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Confirm Password</label>
                                    <div className="mt-1 relative rounded-md shadow-sm">
                                        <input 
                                            required 
                                            type={showConfirmPassword ? "text" : "password"} 
                                            className="block w-full border border-gray-300 rounded-lg py-2 px-3 pr-10 text-sm focus:ring-emerald-500 focus:border-emerald-500" 
                                            value={formData.confirmPassword} 
                                            onChange={e => setFormData({...formData, confirmPassword: e.target.value})} 
                                        />
                                        <button
                                            type="button"
                                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 min-h-[44px] min-w-[44px] justify-center"
                                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                        >
                                            {showConfirmPassword ? (
                                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                                                </svg>
                                            ) : (
                                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                                </svg>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Section 2: Contest Details */}
                    <div className="bg-purple-50 p-3 sm:p-4 rounded-xl border border-purple-200">
                        <h3 className="text-xs sm:text-sm font-bold text-purple-800 uppercase mb-3 border-b border-purple-200 pb-2">2. Contest Application</h3>
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">Position</label>
                                    <select className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-sm" value={formData.position} onChange={e => setFormData({...formData, position: e.target.value})}>
                                        {positions.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
                                    </select>
                                    <p className="text-[11px] sm:text-xs text-purple-700 mt-1 font-medium">Form Price: ₦{selectedPosPrice.toLocaleString()}</p>
                                </div>
                                <div>
                                    <label className="block text-xs sm:text-sm font-medium text-gray-700">CGPA</label>
                                    <input required type="text" placeholder="e.g. 3.50" className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.cgpa} onChange={e => setFormData({...formData, cgpa: e.target.value})} />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs sm:text-sm font-medium text-gray-700">Manifesto</label>
                                <textarea required rows={4} className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" value={formData.manifesto} onChange={e => setFormData({...formData, manifesto: e.target.value})} placeholder="State your vision..."></textarea>
                            </div>
                        </div>
                    </div>

                    {/* Section 3: Uploads */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 pt-2">
                        <div>
                             <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-2">Passport Photo</label>
                             <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center hover:bg-gray-50 bg-white min-h-[120px] flex items-center justify-center">
                                 {passportPreview ? (
                                     <div className="relative">
                                         <img src={passportPreview} className="h-28 sm:h-32 mx-auto object-cover rounded" />
                                         <button type="button" onClick={() => setPassportPreview(null)} className="text-xs text-red-600 underline mt-1 block">Remove</button>
                                     </div>
                                 ) : (
                                     <label className="cursor-pointer block w-full py-2">
                                         <span className="text-emerald-600 text-sm font-medium">Upload Photo</span>
                                         <input type="file" className="hidden" accept="image/*" onChange={(e) => handleImageUpload(e, 'passport')} />
                                     </label>
                                 )}
                             </div>
                        </div>
                        <div>
                             <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-2">Result Document</label>
                             <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center hover:bg-gray-50 bg-white min-h-[120px] flex items-center justify-center">
                                 {resultPreview ? (
                                     <div className="relative">
                                         <img src={resultPreview} className="h-28 sm:h-32 mx-auto object-contain" />
                                         <button type="button" onClick={() => setResultPreview(null)} className="text-xs text-red-600 underline mt-1 block">Remove</button>
                                     </div>
                                 ) : (
                                     <label className="cursor-pointer block w-full py-2">
                                         <span className="text-emerald-600 text-sm font-medium">Upload Result</span>
                                         <input type="file" className="hidden" accept="image/*" onChange={(e) => handleImageUpload(e, 'result')} />
                                     </label>
                                 )}
                             </div>
                        </div>
                    </div>

                    <Button type="submit" className="w-full mt-4" size="lg" isLoading={loading}>Complete Registration</Button>
                </form>
            </div>

            {/* Side Info */}
            <div className="md:w-2/5 bg-gradient-to-br from-purple-900 to-emerald-900 text-white p-6 sm:p-8 flex flex-col justify-center">
                <h3 className="text-2xl font-bold text-white mb-6">Aspirant Guidelines</h3>
                <ul className="space-y-6">
                    <li className="flex items-start">
                        <span className="h-8 w-8 rounded-full bg-white bg-opacity-20 flex items-center justify-center mr-4 font-bold">1</span>
                        <div>
                            <p className="font-bold">One Account, Dual Role</p>
                            <p className="text-sm text-gray-200 mt-1">This form creates your student login AND your aspirant application. You don't need to register twice.</p>
                        </div>
                    </li>
                    <li className="flex items-start">
                        <span className="h-8 w-8 rounded-full bg-white bg-opacity-20 flex items-center justify-center mr-4 font-bold">2</span>
                        <div>
                            <p className="font-bold">Wait for Approval</p>
                            <p className="text-sm text-gray-200 mt-1">Admins will verify your CGPA and details. Once approved, your login will work, and you will appear on the ballot.</p>
                        </div>
                    </li>
                    <li className="flex items-start">
                        <span className="h-8 w-8 rounded-full bg-white bg-opacity-20 flex items-center justify-center mr-4 font-bold">3</span>
                        <div>
                            <p className="font-bold">Track & Vote</p>
                            <p className="text-sm text-gray-200 mt-1">Log in to your dashboard to see your live campaign performance and cast your own vote.</p>
                        </div>
                    </li>
                </ul>
            </div>
        </div>
    </div>
  );
};
