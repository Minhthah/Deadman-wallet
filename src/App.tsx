import { ConnectButton, useCurrentAccount, useSignAndExecuteTransaction, useSuiClient } from "@mysten/dapp-kit";
import { Transaction } from "@mysten/sui/transactions";
import { useState, useEffect, useCallback } from "react";
import "@mysten/dapp-kit/dist/index.css";

// --- CẤU HÌNH ---
// 🔴 ID CONTRACT CỦA BẠN
const PACKAGE_ID = "0xd2cec06c4f2d383206b9ef2d8bc6b958d1f00a8d3a3a404b70442f7cce07cde6"; 
const MODULE_NAME = "vault";
const CLOCK_OBJECT_ID = "0x6";

// --- KIỂU DỮ LIỆU ---
type AppView = "auth" | "setup" | "dashboard" | "claim_mode";

export default function App() {
  const account = useCurrentAccount();
  const client = useSuiClient();
  const { mutate: signAndExecute } = useSignAndExecuteTransaction();

  // --- STATE ---
  const [view, setView] = useState<AppView>("auth");
  const [loading, setLoading] = useState(false);
  const [shareLink, setShareLink] = useState("");

  // Demo zkLogin State
  const [isZkLogin, setIsZkLogin] = useState(false);
  const [demoAddress, setDemoAddress] = useState("");

  // Form Data
  const [beneficiary, setBeneficiary] = useState("");
  const [depositAmount, setDepositAmount] = useState(0.1);
  const [intervalTime, setIntervalTime] = useState(1);     

  // Blockchain Data
  const [vaultId, setVaultId] = useState<string | null>(localStorage.getItem("sui_vault_id"));
  const [ownerCapId, setOwnerCapId] = useState<string | null>(localStorage.getItem("sui_cap_id"));
  const [vaultBalance, setVaultBalance] = useState<number>(0);

  // ==================================================================================
  // PHẦN 1: CÁC HÀM HỖ TRỢ (HELPER FUNCTIONS)
  // ==================================================================================

  const saveToLocalStorage = (vId: string, capId: string) => {
    setVaultId(vId);
    setOwnerCapId(capId);
    localStorage.setItem("sui_vault_id", vId);
    localStorage.setItem("sui_cap_id", capId);
  };

  const fetchVaultBalance = useCallback(async (id: string) => {
    // SỬA: Nếu là login ảo HOẶC id là id ảo -> Hiển thị số dư giả
    if (isZkLogin || (id && id.includes("demo"))) {
      setVaultBalance(depositAmount); // Lấy luôn số tiền đã nhập làm số dư
      return;
    }
    try {
      const data = await client.getObject({ id, options: { showContent: true } });
      const content = data.data?.content as any;
      if (content?.fields?.balance) {
        setVaultBalance(content.fields.balance / 1_000_000_000);
      }
    } catch (e) {
      console.error("Lỗi đọc số dư:", e);
    }
  }, [client, isZkLogin, depositAmount]);

  // Giả lập đăng nhập Google
  const handleGoogleLogin = () => {
    setLoading(true);
    setTimeout(() => {
      const fakeAddress = "0x7d2...google_user";
      setDemoAddress(fakeAddress);
      setIsZkLogin(true);
      setLoading(false);
      if (view !== "claim_mode") setView("setup");
      alert("🎉 Đăng nhập Google thành công! (Mô phỏng zkLogin)");
    }, 1500);
  };

  // ==================================================================================
  // PHẦN 2: LOGIC TỰ ĐỘNG (EFFECTS)
  // ==================================================================================

  // Effect A: Kiểm tra Link chia sẻ (Người thừa kế)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedVaultId = params.get("vault_id");

    if (sharedVaultId) {
      setVaultId(sharedVaultId);
      setView("claim_mode");
      fetchVaultBalance(sharedVaultId);
    }
  }, [fetchVaultBalance]);

  // Effect B: Tự động quét ví (Chủ tài sản)
  useEffect(() => {
    if (view === "claim_mode" || isZkLogin || !account) return;

    const scanWallet = async () => {
      if (vaultId) {
        setView("dashboard");
        fetchVaultBalance(vaultId);
        return;
      }

      setLoading(true);
      try {
        const keyType = `${PACKAGE_ID}::${MODULE_NAME}::OwnerCap`;
        const objects = await client.getOwnedObjects({
          owner: account.address,
          filter: { StructType: keyType },
          options: { showContent: true },
        });

        if (objects.data.length > 0) {
          const keyObject = objects.data[0].data?.content as any;
          const foundVaultId = keyObject.fields.vault_id;
          const foundCapId = objects.data[0].data?.objectId || ""; // Fix lỗi undefined

          saveToLocalStorage(foundVaultId, foundCapId);
          setView("dashboard");
          fetchVaultBalance(foundVaultId);
        } else if (view !== "auth") {
          setView("setup");
        }
      } catch (error) {
        console.error("Lỗi quét ví:", error);
      } finally {
        setLoading(false);
      }
    };

    scanWallet();
  }, [account, vaultId, isZkLogin, view, client, fetchVaultBalance]);

  // ==================================================================================
  // PHẦN 3: TƯƠNG TÁC BLOCKCHAIN
  // ==================================================================================

  // 1. Tạo Két
  const handleCreateVault = () => {
    if (isZkLogin) {
      setLoading(true);
      setTimeout(() => {
        // Tạo ID giả có chữ demo
        const demoId = "0x_demo_" + Math.floor(Math.random() * 10000);
        saveToLocalStorage(demoId, "0x_demo_cap");
        
        // Tạo link
        const link = `${window.location.origin}?vault_id=${demoId}`;
        setShareLink(link);
        
        setView("dashboard");
        setLoading(false);
        alert("✅ Đã tạo Di chúc thành công (Demo Mode)");
      }, 2000);
      return;
    }

    if (!account) return;
    setLoading(true);
    const tx = new Transaction();
    const [coin] = tx.splitCoins(tx.gas, [tx.pure.u64(depositAmount * 1_000_000_000)]);

    tx.moveCall({
      target: `${PACKAGE_ID}::${MODULE_NAME}::create_vault`,
      arguments: [
        coin,
        tx.pure.address(beneficiary),
        tx.pure.u64(intervalTime * 60 * 1000),
        tx.object(CLOCK_OBJECT_ID)
      ],
    });

    signAndExecute({ transaction: tx as any }, {
      onSuccess: async () => {
        alert("✅ Giao dịch thành công! Đang cập nhật...");
        setTimeout(async () => {
            const keyType = `${PACKAGE_ID}::${MODULE_NAME}::OwnerCap`;
            const objects = await client.getOwnedObjects({
                owner: account.address,
                filter: { StructType: keyType },
                options: { showContent: true },
            });
            
            if(objects.data.length > 0) {
                 const keyObject = objects.data[0].data?.content as any;
                 const newId = keyObject.fields.vault_id;
                 const newCap = objects.data[0].data?.objectId || "";
                 saveToLocalStorage(newId, newCap);
                 
                 const link = `${window.location.origin}?vault_id=${newId}`;
                 setShareLink(link);
                 setView("dashboard");
            }
            setLoading(false);
        }, 3000);
      },
      onError: (err) => {
        alert("❌ Lỗi: " + err.message);
        setLoading(false);
      }
    });
  };

  // 2. Ping
  const handlePing = () => {
    if (isZkLogin) { alert("✅ PING thành công! (Demo)"); return; }
    
    if (!vaultId || !ownerCapId) {
        alert("❌ Lỗi: Không tìm thấy thông tin Két sắt.");
        return;
    }

    const tx = new Transaction();
    tx.moveCall({
      target: `${PACKAGE_ID}::${MODULE_NAME}::ping`,
      arguments: [tx.object(ownerCapId), tx.object(vaultId), tx.object(CLOCK_OBJECT_ID)]
    });

    signAndExecute({ transaction: tx as any }, {
      onSuccess: () => alert("✅ Đã xác nhận an toàn!"),
      onError: (err) => alert("❌ Lỗi Ping: " + err.message)
    });
  };

  // 3. Claim (ĐÃ SỬA: Handle cả ID demo)
  const handleClaim = () => {
    // SỬA: Nếu đang dùng Google Login HOẶC cái ID vault là ID giả (có chữ demo)
    if (isZkLogin || (vaultId && vaultId.includes("demo"))) { 
        alert("💰 [DEMO] RÚT TIỀN THÀNH CÔNG! (Mô phỏng)\nTài sản giả lập đã được chuyển về ví của bạn."); 
        return; 
    }

    if (!vaultId) {
        alert("❌ Lỗi: Thiếu ID Vault.");
        return;
    }

    const tx = new Transaction();
    tx.moveCall({
      target: `${PACKAGE_ID}::${MODULE_NAME}::claim`,
      arguments: [tx.object(vaultId), tx.object(CLOCK_OBJECT_ID)]
    });

    signAndExecute({ transaction: tx as any }, {
      onSuccess: () => {
        alert("💰 RÚT TIỀN THÀNH CÔNG!");
        fetchVaultBalance(vaultId);
      },
      onError: (err) => alert("❌ Lỗi Claim: " + err.message)
    });
  };

  const displayAddress = isZkLogin ? demoAddress : account?.address;

  // ==================================================================================
  // PHẦN 4: GIAO DIỆN
  // ==================================================================================
  return (
    <div className="p-4 md:p-8 text-slate-100 font-sans min-h-screen">
      
      {/* AUTH SCREEN */}
      {view === "auth" && (
        <section className="animate-fadeIn max-w-md mx-auto mt-20 text-center">
            <div className="mb-8">
                <div className="w-20 h-20 bg-sky-500 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-2xl shadow-sky-500/20">
                    <i className="fa-solid fa-vault text-white text-4xl"></i>
                </div>
                <h1 className="text-4xl font-extrabold tracking-tight">SuiInherit</h1>
                <p className="text-slate-400 mt-2 text-lg">Di chúc số trên Blockchain</p>
            </div>

            <div className="glass p-8 rounded-[2rem] space-y-4">
                <button onClick={handleGoogleLogin} disabled={loading}
                    className="w-full bg-white text-slate-900 font-bold rounded-2xl py-4 flex items-center justify-center gap-3 hover:bg-slate-100 transition shadow-lg">
                    {loading ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-brands fa-google text-red-500 text-xl"></i>}
                    <span>Đăng nhập với Google</span>
                </button>
                
                <div className="relative py-4">
                    <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-white/10"></div></div>
                    <div className="relative flex justify-center text-xs uppercase"><span className="bg-[#0f172a] px-2 text-slate-500">Hoặc Ví Web3</span></div>
                </div>

                <div className="w-full flex justify-center">
                    <ConnectButton 
                        connectText="Kết nối Ví"
                        className="!bg-white/10 !text-white !font-bold !rounded-2xl !py-4 !w-full !justify-center hover:!bg-white/20" 
                    />
                </div>
            </div>
        </section>
      )}

      {/* SETUP SCREEN */}
      {view === "setup" && (
        <section className="animate-fadeIn max-w-2xl mx-auto mt-10">
            <div className="glass p-8 md:p-12 rounded-[2.5rem]">
                <h2 className="text-3xl font-bold mb-2">Thiết lập Di Chúc</h2>
                <div className="flex items-center gap-2 mb-8 bg-black/20 p-2 px-4 rounded-xl w-fit border border-white/10">
                    <i className={`fa-solid ${isZkLogin ? 'fa-google text-red-500' : 'fa-wallet text-sky-500'}`}></i>
                    <p className="text-slate-400 text-xs font-mono">{displayAddress?.slice(0,6)}...{displayAddress?.slice(-4)}</p>
                </div>

                <div className="space-y-6">
                    <div>
                        <label className="text-slate-400 text-sm font-bold ml-1">NGƯỜI THỪA KẾ</label>
                        <input type="text" placeholder="0x... hoặc email" onChange={(e) => setBeneficiary(e.target.value)}
                            className="w-full bg-white/5 border border-white/10 rounded-2xl p-4 mt-2 outline-none focus:border-sky-500 transition font-mono" />
                    </div>
                    <div>
                         <label className="text-slate-400 text-sm font-bold ml-1">THỜI GIAN CHỜ (PING)</label>
                         <div className="grid grid-cols-3 gap-4 mt-2">
                            {[1, 5, 10].map(m => (
                                <button key={m} onClick={() => setIntervalTime(m)}
                                    className={`p-3 rounded-xl transition font-bold border ${intervalTime === m ? 'bg-sky-500 border-sky-500 text-white' : 'glass border-transparent hover:bg-white/10 text-slate-400'}`}>
                                    {m} Phút
                                </button>
                            ))}
                        </div>
                    </div>
                    <div>
                         <label className="text-slate-400 text-sm font-bold ml-1">SỐ TIỀN BẢO VỆ (SUI)</label>
                         <input type="number" value={depositAmount} onChange={(e) => setDepositAmount(Number(e.target.value))}
                            className="w-full bg-white/5 border border-white/10 rounded-2xl p-4 mt-2 outline-none focus:border-sky-500 transition font-mono text-lg" />
                    </div>
                    
                    <button onClick={handleCreateVault} disabled={loading}
                        className="btn-primary w-full p-5 rounded-2xl font-bold text-lg mt-4 disabled:opacity-50 hover:scale-[1.01] transition">
                        {loading ? "Đang xử lý..." : "Xác nhận & Tạo Di Chúc"}
                    </button>
                </div>
            </div>
        </section>
      )}

      {/* DASHBOARD SCREEN */}
      {view === "dashboard" && (
        <section className="animate-fadeIn max-w-4xl mx-auto mt-10">
            <header className="flex justify-between items-center mb-8">
                <div className="flex items-center gap-2 text-xl font-bold text-sky-400">
                    <i className="fa-solid fa-shield-halved"></i> Quản lý Tài Sản
                </div>
                <button onClick={() => {localStorage.clear(); window.location.reload()}} className="text-xs text-slate-500 hover:text-white underline">
                    Đăng xuất
                </button>
            </header>

            {shareLink && (
                <div className="mb-8 bg-gradient-to-r from-emerald-500/10 to-teal-500/10 border border-emerald-500/30 p-6 rounded-3xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-20"><i className="fa-solid fa-link text-6xl text-emerald-500"></i></div>
                    <h3 className="text-emerald-400 font-bold mb-1 flex items-center gap-2"><i className="fa-solid fa-circle-check"></i> Đã tạo Di chúc thành công!</h3>
                    <p className="text-sm text-slate-300 mb-4 max-w-lg">Gửi link này cho người thừa kế:</p>
                    <div className="flex gap-2 relative z-10">
                        <input type="text" value={shareLink} readOnly className="w-full bg-black/40 text-emerald-300 p-3 rounded-xl font-mono text-sm border border-white/5" />
                        <button onClick={() => {navigator.clipboard.writeText(shareLink); alert("Đã copy link!");}} 
                            className="bg-emerald-500 text-black px-6 rounded-xl font-bold hover:bg-emerald-400 transition">
                            Copy
                        </button>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="glass p-10 rounded-[2.5rem] text-center flex flex-col justify-center items-center">
                    <div className="vitality-ring mb-6 scale-110">
                        <div className="relative z-10 flex flex-col items-center">
                            <p className="text-6xl font-black text-white">{intervalTime}</p>
                            <p className="text-slate-400 text-xs mt-1 tracking-widest">PHÚT CÒN LẠI</p>
                        </div>
                    </div>
                    <button onClick={handlePing} className="btn-primary w-full py-4 rounded-2xl font-bold text-lg shadow-lg shadow-sky-500/20 hover:-translate-y-1 transition">
                        <i className="fa-solid fa-fingerprint mr-2"></i> TÔI CÒN SỐNG
                    </button>
                </div>

                <div className="flex flex-col gap-6">
                    <div className="glass p-8 rounded-[2rem]">
                        <h4 className="text-slate-400 text-xs font-bold uppercase mb-2">TỔNG TÀI SẢN</h4>
                        <p className="text-4xl font-bold text-white flex items-center gap-2">
                            {vaultBalance} <span className="text-lg text-sky-500 bg-sky-500/10 px-2 rounded-lg">SUI</span>
                        </p>
                    </div>
                    <div className="glass p-8 rounded-[2rem] border-l-4 border-purple-500 flex-1">
                        <h4 className="text-slate-400 text-xs font-bold uppercase mb-2">NGƯỜI THỪA KẾ</h4>
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white font-bold text-xs">U</div>
                            <div>
                                <p className="text-white font-mono text-sm break-all line-clamp-1">{beneficiary || "Chưa cập nhật"}</p>
                                <p className="text-xs text-purple-400">Trạng thái: Đang chờ</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
      )}

      {/* CLAIM MODE SCREEN */}
      {view === "claim_mode" && (
        <section className="animate-fadeIn max-w-md mx-auto mt-20">
             <div className="glass p-8 rounded-[3rem] border border-red-500/30 text-center shadow-2xl shadow-red-900/20 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-red-500 to-orange-500"></div>
                <div className="w-24 h-24 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
                    <i className="fa-solid fa-gift text-red-500 text-4xl animate-bounce"></i>
                </div>
                
                <h2 className="text-3xl font-bold mb-2 text-white">Di Chúc Số</h2>
                <p className="text-slate-400 mb-8 text-sm">Bạn đã nhận được quyền thừa kế.</p>
                
                <div className="bg-black/30 border border-white/5 p-6 rounded-2xl mb-8">
                    <p className="text-xs text-slate-500 uppercase tracking-widest mb-1">GIÁ TRỊ TÀI SẢN</p>
                    <p className="text-4xl font-black text-white">{vaultBalance} SUI</p>
                </div>

                {!account ? (
                     <div className="w-full">
                        <ConnectButton connectText="Kết nối ví để Rút tiền" className="!bg-white !text-black !font-bold !rounded-xl !py-4 !w-full !justify-center hover:!bg-slate-200" />
                    </div>
                ) : (
                    <button onClick={handleClaim} className="w-full bg-gradient-to-r from-red-500 to-orange-600 text-white font-bold py-4 rounded-2xl text-lg shadow-lg shadow-red-500/40 hover:scale-[1.02] transition">
                        <i className="fa-solid fa-file-signature mr-2"></i> KÝ & RÚT TIỀN NGAY
                    </button>
                )}
             </div>
        </section>
      )}
    </div>
  );
}