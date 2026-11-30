
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { db } from '../services/mockDb';

export const Register: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    matricNo: '',
    email: '',
    department: '',
    level: 'ND I',
    password: '',
    confirmPassword: ''
  });

  const LEVELS = ['ND I', 'ND II', 'HND I', 'HND II'];

  useEffect(() => {
    const fetchDepts = async () => {
        try {
            const depts = await db.getDepartments();
            if (depts && depts.length > 0) {
                setDepartments(depts);
                if (!formData.department) {
                    setFormData(prev => ({ ...prev, department: depts[0] }));
                }
            } else {
                throw new Error("No departments found in DB");
            }
        } catch (e) {
            console.warn("Failed to load departments from DB, using fallback list.", e);
            const fallbackDepts = [
                'Computer Science',
                'Software Engineering',
                'Cyber Security',
                'Information Technology',
                'Information Systems',
                'Data Science'
            ];
            setDepartments(fallbackDepts);
            if (!formData.department) {
                setFormData(prev => ({ ...prev, department: fallbackDepts[0] }));
            }
        }
    };
    fetchDepts();
  }, []);

  const handleClearData = () => {
      if (window.confirm("This will clear all local data to fix the storage error. Continue?")) {
          localStorage.clear();
          window.location.reload();
      }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!formData.email.trim() || !formData.email.includes('@')) {
      setError('Please enter a valid email address for account verification and password recovery.');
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
    setLoading(true);
    try {
      await db.register({
        fullName: formData.fullName,
        matricNo: formData.matricNo,
        email: formData.email.trim().toLowerCase(),
        department: formData.department,
        level: formData.level,
        passwordHash: formData.password
      });
      setSuccessMessage('Registration created. Confirm your email, sign in, and upload your student ID card from the registration status page. Administrator review starts after the secure upload.');
    } catch (err: any) {
      console.error(err);
      if (err.message && (err.message.includes('quota') || err.name === 'QuotaExceededError')) {
        setError("STORAGE FULL");
      } else {
        setError(err.message || 'Registration failed');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto bg-white rounded-xl shadow overflow-hidden flex flex-col md:flex-row my-4 sm:my-8 mx-3 sm:mx-auto">
      <div className="md:w-1/2 p-4 sm:p-6 md:p-8 border-r border-gray-100">
        <div onClick={() => navigate('/')} className="mb-4 sm:mb-6 flex items-center text-sm text-gray-500 cursor-pointer hover:text-emerald-600 transition-colors">
            <svg className="w-4 h-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
            Back to Home
        </div>
        
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-4 sm:mb-6">Student Registration</h2>
        
        {error === "STORAGE FULL" ? (
             <div className="bg-red-50 text-red-700 p-4 rounded-lg mb-4 text-xs sm:text-sm border border-red-200">
                <p className="font-bold mb-2">Browser Storage Full</p>
                <p className="mb-3">The demo database has run out of space for images.</p>
                <button 
                    type="button"
                    onClick={handleClearData}
                    className="bg-red-600 text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-red-700 transition"
                >
                    Clear Data & Reset App
                </button>
             </div>
        ) : error && (
            <div className="bg-red-50 text-red-700 p-3 rounded-lg mb-4 text-xs sm:text-sm break-words">{error}</div>
        )}

        {successMessage && (
          <div className="bg-emerald-50 text-emerald-800 p-4 rounded-lg mb-4 text-xs sm:text-sm border border-emerald-200 space-y-2">
            <p className="font-semibold">{successMessage}</p>
            <Button type="button" size="sm" onClick={() => navigate('/login')}>
              Proceed to Login
            </Button>
          </div>
        )}
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs sm:text-sm font-medium text-gray-700">Full Name</label>
            <input 
              required
              type="text"
              className="mt-1 block w-full border border-gray-300 rounded-lg shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500"
              value={formData.fullName}
              onChange={(e) => setFormData({...formData, fullName: e.target.value})}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="block text-xs sm:text-sm font-medium text-gray-700">Matriculation Number</label>
              <input 
                required
                type="text"
                className="mt-1 block w-full border border-gray-300 rounded-lg shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500"
                value={formData.matricNo}
                onChange={(e) => setFormData({...formData, matricNo: e.target.value})}
              />
            </div>
            <div>
              <label className="block text-xs sm:text-sm font-medium text-gray-700">Email Address</label>
              <input 
                required
                type="email"
                placeholder="student@example.com"
                className="mt-1 block w-full border border-gray-300 rounded-lg shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500"
                value={formData.email}
                onChange={(e) => setFormData({...formData, email: e.target.value})}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label className="block text-xs sm:text-sm font-medium text-gray-700">Department</label>
                <select 
                className="mt-1 block w-full border border-gray-300 rounded-lg shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 bg-white"
                value={formData.department}
                onChange={(e) => setFormData({...formData, department: e.target.value})}
                >
                {departments.length === 0 ? <option>Loading...</option> : null}
                {departments.map(dept => (
                    <option key={dept} value={dept}>{dept}</option>
                ))}
                </select>
              </div>
              <div>
                  <label className="block text-xs sm:text-sm font-medium text-gray-700">Student Level</label>
                  <select 
                    className="mt-1 block w-full border border-gray-300 rounded-lg shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 bg-white"
                    value={formData.level}
                    onChange={(e) => setFormData({...formData, level: e.target.value})}
                  >
                      {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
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
                    onChange={(e) => setFormData({...formData, password: e.target.value})}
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
                <label className="block text-xs sm:text-sm font-medium text-gray-700">Confirm</label>
                <div className="mt-1 relative rounded-md shadow-sm">
                    <input 
                    required
                    type={showConfirmPassword ? "text" : "password"}
                    className="block w-full border border-gray-300 rounded-lg py-2 px-3 pr-10 text-sm focus:ring-emerald-500 focus:border-emerald-500"
                    value={formData.confirmPassword}
                    onChange={(e) => setFormData({...formData, confirmPassword: e.target.value})}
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

          <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
            After confirming your email and signing in, you will upload your student ID card from your registration status page. This keeps the upload tied to your verified account.
          </p>

          <div className="pt-4">
            <Button type="submit" className="w-full" isLoading={loading}>
              Register Account
            </Button>
          </div>
          
          <div className="text-center mt-4">
            <p className="text-xs sm:text-sm text-gray-600">
                Already registered? <span className="text-emerald-600 cursor-pointer hover:underline font-medium" onClick={() => navigate('/login')}>Login here</span>
            </p>
          </div>
        </form>
      </div>
      
      {/* Right side info panel */}
      <div className="md:w-1/2 bg-emerald-50 p-4 sm:p-6 md:p-8 flex flex-col justify-center border-t md:border-t-0 md:border-l border-emerald-100">
        <h3 className="text-lg sm:text-xl font-bold text-emerald-800 mb-4">Registration Process</h3>
        <ul className="space-y-4 sm:space-y-6">
            <li className="flex">
                <div className="flex-shrink-0 h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-emerald-200 text-emerald-700 flex items-center justify-center font-bold mr-3 sm:mr-4 text-xs sm:text-sm">1</div>
                <div>
                    <h4 className="text-base sm:text-lg font-medium text-emerald-900">Fill your details</h4>
                    <p className="text-xs sm:text-sm text-emerald-700">Provide accurate information matching your school records.</p>
                </div>
            </li>
            <li className="flex">
                <div className="flex-shrink-0 h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-emerald-200 text-emerald-700 flex items-center justify-center font-bold mr-3 sm:mr-4 text-xs sm:text-sm">2</div>
                <div>
                    <h4 className="text-base sm:text-lg font-medium text-emerald-900">Confirm email and upload ID Card</h4>
                    <p className="text-xs sm:text-sm text-emerald-700">Sign in after confirming your email, then upload a clear ID card image on your status page.</p>
                </div>
            </li>
            <li className="flex">
                <div className="flex-shrink-0 h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-emerald-200 text-emerald-700 flex items-center justify-center font-bold mr-3 sm:mr-4 text-xs sm:text-sm">3</div>
                <div>
                    <h4 className="text-base sm:text-lg font-medium text-emerald-900">Await Approval</h4>
                    <p className="text-xs sm:text-sm text-emerald-700">Admins will verify your identity. You will be notified via email.</p>
                </div>
            </li>
            <li className="flex">
                <div className="flex-shrink-0 h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-emerald-200 text-emerald-700 flex items-center justify-center font-bold mr-3 sm:mr-4 text-xs sm:text-sm">4</div>
                <div>
                    <h4 className="text-base sm:text-lg font-medium text-emerald-900">Login & Vote</h4>
                    <p className="text-xs sm:text-sm text-emerald-700">Once approved, access the dashboard to cast your vote.</p>
                </div>
            </li>
        </ul>
      </div>
    </div>
  );
};
