import { useState, useEffect, useCallback, useMemo } from "react";
import { auth, db } from "./firebase";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
} from "firebase/auth";
import {
  collection,
  getDocs,
  writeBatch,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  query,
  orderBy,
  limit,
} from "firebase/firestore";
/* ═══════════════════════════════════════════════════════════════
   FIREBASE STORAGE LAYER
═══════════════════════════════════════════════════════════════ */
const COLLECTIONS = {
  students: "students",
  teachers: "teachers",
  staff: "staff",
  announcements: "announcements",
  customFields: "customFields",
  attendance: "attendance",
  teacherAttendance: "teacherAttendance",
  staffAttendance: "staffAttendance",
  examResults: "examResults",
  users: "users",
  usernames: "usernames",
  auditLogs: "auditLogs",
  backups: "backups",
  appSettings: "appSettings",
};

const SCHOOL = {
  name: "Guru Nanak Sr. Sec School",
  short: "GNSS",
  city: "Sangoha, Karnal",
  affiliation: "ICSE Affiliated",
  phone: "0184-2690XXX",
  estd: "2000",
};

const ENTERPRISE = {
  version: "1.0.0-enterprise",
  environment: "Production-ready",
  academicYear: "2026 – 2027",
  defaultRole: "staff",
  supportEmail: "admin@gnss.edu.in",
};

const ROLE_PERMISSIONS = {
  admin: ["dashboard", "students", "teachers", "staff", "attendance", "results", "reports", "announcements", "settings", "admin", "enterprise", "myprofile"],
  principal: ["dashboard", "students", "teachers", "staff", "attendance", "results", "reports", "announcements", "settings", "admin", "enterprise", "myprofile"],
  teacher: ["dashboard", "myprofile", "students", "attendance", "results", "announcements"],
  student: ["dashboard", "myprofile", "attendance", "results", "announcements"],
  parent: ["dashboard", "myprofile", "results", "announcements"],
  staff: ["dashboard", "myprofile", "attendance", "announcements"],
};

const roleIsElevated = (role) => ["admin", "principal"].includes(String(role || "").toLowerCase());
const cleanKey = (value) => String(value || "").trim().toLowerCase();
const findLinkedTeacherRecord = (teachers = [], userProfile = {}, currentUser = {}) => {
  const uid = currentUser?.uid || userProfile?.uid || "";
  const email = cleanKey(currentUser?.email || userProfile?.email || "");
  return teachers.find((t) =>
    (uid && (t.linkedUserUid === uid || t.uid === uid || t.createdBy === uid)) ||
    (email && cleanKey(t.email) === email)
  ) || null;
};
const getTeacherAssignment = (teachers = [], userProfile = {}, currentUser = {}) => {
  const record = findLinkedTeacherRecord(teachers, userProfile, currentUser);
  return {
    record,
    cls: userProfile?.classInCharge || userProfile?.assignedClass || userProfile?.class || userProfile?.cls || record?.classInCharge || record?.assignedClass || record?.cls || "",
    sec: userProfile?.section || userProfile?.assignedSection || userProfile?.sec || record?.section || record?.assignedSection || record?.sec || "A",
  };
};
const findOwnTeacherRecord = (teachers = [], userProfile = {}, currentUser = {}) => {
  const uid = String(currentUser?.uid || userProfile?.uid || "").trim();
  const email = cleanKey(currentUser?.email || userProfile?.email || "");
  return teachers.find((t = {}) => {
    const recordEmail = cleanKey(t.email || t.teacherEmail || t.loginEmail || "");
    return (
      (uid && (String(t.id || "") === uid || String(t.uid || "") === uid || String(t.linkedUserUid || "") === uid || String(t.userUid || "") === uid || String(t.authUid || "") === uid || String(t.createdBy || "") === uid)) ||
      (email && recordEmail === email)
    );
  }) || null;
};

const findOwnStaffRecord = (staff = [], userProfile = {}, currentUser = {}) => {
  const uid = String(currentUser?.uid || userProfile?.uid || "").trim();
  const email = cleanKey(currentUser?.email || userProfile?.email || "");
  return staff.find((st = {}) => {
    const recordEmail = cleanKey(st.email || st.staffEmail || st.loginEmail || "");
    return (
      (uid && (String(st.id || "") === uid || String(st.uid || "") === uid || String(st.linkedUserUid || "") === uid || String(st.userUid || "") === uid || String(st.authUid || "") === uid || String(st.createdBy || "") === uid)) ||
      (email && recordEmail === email)
    );
  }) || null;
};
const teacherCanManageStudentRecord = (student = {}, teachers = [], userProfile = {}, currentUser = {}) => {
  const assignment = getTeacherAssignment(teachers, userProfile, currentUser);
  if (!assignment.cls) return false;
  const classOk = String(student.cls || student.class || "") === String(assignment.cls);
  const sectionOk = !assignment.sec || String(student.sec || student.section || "A") === String(assignment.sec || "A");
  return classOk && sectionOk;
};

const findOwnStudentRecord = (students = [], userProfile = {}, currentUser = {}) => {
  const uid = String(currentUser?.uid || userProfile?.uid || "").trim();
  const email = cleanKey(currentUser?.email || userProfile?.email || "");
  const profileLinks = [
    userProfile?.studentId,
    userProfile?.linkedStudentId,
    userProfile?.childStudentId,
    userProfile?.childId,
    userProfile?.linkIdentifier,
    userProfile?.admNo,
  ].filter(Boolean).map((x) => String(x).trim());

  return students.find((s = {}) => {
    const recordEmail = cleanKey(s.email || s.studentEmail || s.loginEmail || "");
    const uidMatch = uid && (
      String(s.id || "") === uid ||
      String(s.uid || "") === uid ||
      String(s.linkedUserUid || "") === uid ||
      String(s.userUid || "") === uid ||
      String(s.authUid || "") === uid ||
      String(s.createdBy || "") === uid
    );
    const emailMatch = email && recordEmail === email;
    const linkMatch = profileLinks.some((x) =>
      String(s.id || "") === x ||
      String(s.admNo || "") === x ||
      String(s.admissionNo || "") === x ||
      String(s.roll || "") === x
    );
    return uidMatch || emailMatch || linkMatch;
  }) || null;
};

const getStudentIdentityKeys = (student = {}, userProfile = {}, currentUser = {}) => {
  return [...new Set([
    student?.id,
    student?.uid,
    student?.linkedUserUid,
    student?.userUid,
    student?.authUid,
    student?.admNo,
    student?.admissionNo,
    userProfile?.studentId,
    userProfile?.linkedStudentId,
    userProfile?.childStudentId,
    userProfile?.childId,
    userProfile?.linkIdentifier,
    userProfile?.admNo,
    currentUser?.uid,
    currentUser?.uid ? `student_${currentUser.uid}` : "",
  ].filter(Boolean).map((x) => String(x)) )];
};

const FIRESTORE_RULES_TEMPLATE = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function userRole() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role; }
    function isAdmin() { return signedIn() && (userRole() == 'admin' || userRole() == 'principal'); }
    function isTeacher() { return signedIn() && userRole() == 'teacher'; }

    match /users/{userId} {
      allow read: if signedIn();
      allow create: if signedIn() && request.auth.uid == userId;
      allow update, delete: if isAdmin();
    }

    match /students/{docId} { allow read: if signedIn(); allow write: if isAdmin(); }
    match /teachers/{docId} { allow read: if isAdmin() || isTeacher(); allow write: if isAdmin(); }
    match /staff/{docId} { allow read, write: if isAdmin(); }
    match /examResults/{docId} { allow read: if signedIn(); allow write: if isAdmin() || isTeacher(); }
    match /attendance/{docId} { allow read: if signedIn(); allow write: if isAdmin() || isTeacher(); }
    match /teacherAttendance/{docId} { allow read, write: if isAdmin(); }
    match /staffAttendance/{docId} { allow read, write: if isAdmin(); }
    match /auditLogs/{docId} { allow read, write: if isAdmin(); }
    match /backups/{docId} { allow read, write: if isAdmin(); }
    match /{document=**} { allow read, write: if false; }
  }
}`;

const CLASSES = ["Nursery", "LKG", "UKG", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th-Sci", "11th-Com", "12th-Sci", "12th-Com"];
const SECTIONS = ["A", "B", "C"];
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"];
const SUBJECTS = ["Mathematics", "English", "Hindi", "Punjabi", "Science", "Social Science", "Physics", "Chemistry", "Biology", "History", "Geography", "Political Science", "Economics", "Accountancy", "Business Studies", "Physical Education", "Computer Science", "Art & Craft", "Music", "Moral Science"];
const STAFF_ROLES = ["Principal", "Vice Principal", "Head Teacher", "Administrative Officer", "Accountant", "Librarian", "Lab Assistant", "Peon", "Security Guard", "Sweeper", "Driver", "Receptionist", "Nurse", "Counsellor", "Sports Coach", "Other"];
const CATEGORIES = ["General", "SC", "ST", "OBC", "EWS"];
const ANN_TYPES = ["Holiday", "Cultural Event", "Exam", "PTM", "Sports", "Emergency", "General"];
const STATUS_COLORS = { P: ["#14532D", "#DCFCE7"], A: ["#7F1D1D", "#FEE2E2"], L: ["#713F12", "#FEF9C3"] };

const withTimeout = (promise, ms = 5000) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Firebase timeout")), ms)
    ),
  ]);

const readCollection = async (collectionName) => {
  const snapshot = await withTimeout(
    getDocs(collection(db, collectionName)),
    5000
  );

  return snapshot.docs.map((docSnap) => ({
    id: docSnap.id,
    ...docSnap.data(),
  }));
};

const syncCollection = async (collectionName, rows) => {
  const batch = writeBatch(db);
  const colRef = collection(db, collectionName);
  const existing = await getDocs(colRef);

  const normalizedRows = rows.map((row) => ({
    ...row,
    id: String(row.id || Date.now() + Math.random()),
  }));

  const nextIds = new Set(normalizedRows.map((row) => row.id));

  existing.docs.forEach((docSnap) => {
    if (!nextIds.has(docSnap.id)) {
      batch.delete(doc(db, collectionName, docSnap.id));
    }
  });

  normalizedRows.forEach((row) => {
    batch.set(doc(db, collectionName, row.id), row, { merge: true });
  });

  await batch.commit();
  return normalizedRows;
};


// Adds global profile metadata so admin can see who created/updated every record.
// Data still saves in global collections: students, teachers, staff, examResults.
const applyProfileMeta = (rows = [], existingRows = [], currentUser = null, userProfile = null) => {
  const existingById = new Map((existingRows || []).map((r) => [String(r.id), r]));
  const actorUid = currentUser?.uid || userProfile?.uid || "unknown";
  const actorEmail = currentUser?.email || userProfile?.email || "unknown";
  const actorName = userProfile?.name || currentUser?.displayName || actorEmail || "School User";
  const now = new Date().toISOString();

  return (rows || []).map((row) => {
    const id = String(row.id || Date.now() + Math.random());
    const old = existingById.get(id) || {};
    return {
      ...row,
      id,
      createdBy: row.createdBy || old.createdBy || actorUid,
      createdByEmail: row.createdByEmail || old.createdByEmail || actorEmail,
      createdByName: row.createdByName || old.createdByName || actorName,
      createdAt: row.createdAt || old.createdAt || now,
      updatedBy: actorUid,
      updatedByEmail: actorEmail,
      updatedByName: actorName,
      updatedAt: now,
    };
  });
};

const ProfileMetaBlock = ({ record }) => {
  if (!record) return null;
  const createdAt = record.createdAt ? new Date(record.createdAt).toLocaleString("en-IN") : "—";
  const updatedAt = record.updatedAt ? new Date(record.updatedAt).toLocaleString("en-IN") : "—";
  return (
    <div style={{gridColumn:"1/-1",background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:12,padding:12,marginTop:4}}>
      <div style={{fontSize:11,fontWeight:900,color:"#475569",textTransform:"uppercase",letterSpacing:".07em",marginBottom:8}}>ℹ️ Profile Information</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,fontSize:12,color:"#475569",fontWeight:700}}>
        <div><b>Created By:</b> {record.createdByName || record.createdByEmail || "—"}</div>
        <div><b>Created At:</b> {createdAt}</div>
        <div><b>Last Updated By:</b> {record.updatedByName || record.updatedByEmail || "—"}</div>
        <div><b>Last Updated At:</b> {updatedAt}</div>
      </div>
    </div>
  );
};


const syncAttendance = async (attendanceMap) => {
  const batch = writeBatch(db);

  Object.entries(attendanceMap || {}).forEach(([date, records]) => {
    batch.set(
      doc(db, COLLECTIONS.attendance, date),
      { date, records: records || {} },
      { merge: true }
    );
  });

  await batch.commit();
  return attendanceMap;
};

const syncAttendanceCollection = async (collectionName, attendanceMap) => {
  const batch = writeBatch(db);

  Object.entries(attendanceMap || {}).forEach(([date, records]) => {
    batch.set(
      doc(db, collectionName, date),
      { date, records: records || {} },
      { merge: true }
    );
  });

  await batch.commit();
  return attendanceMap || {};
};

const attendanceDocsToMap = (rows = []) => {
  const obj = {};
  rows.forEach((item) => {
    obj[item.date || item.id] = item.records || {};
  });
  return obj;
};

const getMonthDatesFromBase = (baseDate = todayStr) => {
  const base = new Date(`${baseDate}T00:00:00`);
  const year = base.getFullYear();
  const month = base.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: days }, (_, i) => fmtDate(new Date(year, month, i + 1)));
};

const calcAttendancePercent = (attendanceMap = {}, personId, dates = null) => {
  const dateList = dates || Object.keys(attendanceMap);
  let marked = 0;
  let present = 0;

  dateList.forEach((date) => {
    const status = attendanceMap?.[date]?.[personId];
    if (status) {
      marked += 1;
      if (status === "P") present += 1;
    }
  });

  return marked ? Math.round((present / marked) * 100) : 0;
};

const downloadCsvFile = (filename, rows) => {
  if (!rows.length) {
    alert("No data available to export.");
    return;
  }

  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(","),
    ...rows.map((row) =>
      headers
        .map((h) => `"${String(row[h] ?? "").replaceAll('"', '""')}"`)
        .join(",")
    ),
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

const printReportPdf = (title, rows) => {
  if (!rows.length) {
    alert("No data available to export.");
    return;
  }

  const headers = Object.keys(rows[0]);
  const html = `
    <html>
      <head>
        <title>${title}</title>
        <style>
          body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}
          h1{font-size:20px;margin-bottom:4px}
          .sub{font-size:12px;color:#64748b;margin-bottom:18px}
          table{width:100%;border-collapse:collapse;font-size:12px}
          th,td{border:1px solid #e2e8f0;padding:8px;text-align:left}
          th{background:#eff6ff}
        </style>
      </head>
      <body>
        <h1>${title}</h1>
        <div class="sub">${SCHOOL.name} · ${SCHOOL.city} · Generated ${new Date().toLocaleString("en-IN")}</div>
        <table>
          <thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
          <tbody>${rows.map((r) => `<tr>${headers.map((h) => `<td>${r[h] ?? ""}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>
      </body>
    </html>
  `;

  const win = window.open("", "_blank");
  if (!win) {
    alert("Popup blocked. Please allow popups to export PDF.");
    return;
  }
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
};

const downloadJsonFile = (filename, data) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

const copyTextToClipboard = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
    return true;
  }
};


/* ═══════════════════════════════════════════════════════════════
   SEED DATA
═══════════════════════════════════════════════════════════════ */
const SEED_STUDENTS = [
  {id:"s1",admNo:"GNSS/NUR/001",name:"Aarav Singh",cls:"Nursery",sec:"A",roll:"01",dob:"2021-03-12",gender:"Male",blood:"B+",fatherName:"Rajesh Singh",motherName:"Sunita Singh",phone:"9876501001",altPhone:"",address:"House No.12, Sangoha, Karnal",admDate:"2024-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s2",admNo:"GNSS/NUR/002",name:"Navya Sharma",cls:"Nursery",sec:"A",roll:"02",dob:"2021-05-20",gender:"Female",blood:"A+",fatherName:"Suresh Sharma",motherName:"Priya Sharma",phone:"9876501003",altPhone:"",address:"Near Gurudwara, Sangoha",admDate:"2024-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s3",admNo:"GNSS/LKG/001",name:"Gurpreet Kaur",cls:"LKG",sec:"A",roll:"01",dob:"2020-07-08",gender:"Female",blood:"O+",fatherName:"Harpreet Singh",motherName:"Manpreet Kaur",phone:"9876501005",altPhone:"9876501006",address:"Ward No.3, Sangoha",admDate:"2023-04-01",category:"SC",religion:"Sikh",aadhaar:""},
  {id:"s4",admNo:"GNSS/LKG/002",name:"Arjun Yadav",cls:"LKG",sec:"A",roll:"02",dob:"2020-01-15",gender:"Male",blood:"AB+",fatherName:"Dinesh Yadav",motherName:"Rekha Yadav",phone:"9876501007",altPhone:"",address:"Opp. School, Sangoha",admDate:"2023-04-01",category:"OBC",religion:"Hindu",aadhaar:""},
  {id:"s5",admNo:"GNSS/UKG/001",name:"Simran Kaur",cls:"UKG",sec:"A",roll:"01",dob:"2019-09-22",gender:"Female",blood:"B-",fatherName:"Gurjit Singh",motherName:"Lovepreet Kaur",phone:"9876501009",altPhone:"9876501010",address:"Karnal Road, Sangoha",admDate:"2022-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s6",admNo:"GNSS/1/001",name:"Ishaan Malik",cls:"1st",sec:"A",roll:"01",dob:"2018-04-10",gender:"Male",blood:"A+",fatherName:"Rakesh Malik",motherName:"Asha Malik",phone:"9876501017",altPhone:"9876501018",address:"Malik Colony, Sangoha",admDate:"2021-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s7",admNo:"GNSS/1/002",name:"Preet Kaur",cls:"1st",sec:"A",roll:"02",dob:"2018-08-25",gender:"Female",blood:"B+",fatherName:"Paramjit Singh",motherName:"Gurdeep Kaur",phone:"9876501019",altPhone:"",address:"Gurdwara Street, Sangoha",admDate:"2021-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s8",admNo:"GNSS/2/001",name:"Harsimran Singh",cls:"2nd",sec:"A",roll:"01",dob:"2017-02-08",gender:"Male",blood:"AB+",fatherName:"Kulwant Singh",motherName:"Ravinder Kaur",phone:"9876501033",altPhone:"9876501034",address:"Singh Niwas, Sangoha",admDate:"2020-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s9",admNo:"GNSS/3/001",name:"Vivaan Kapoor",cls:"3rd",sec:"A",roll:"01",dob:"2016-03-05",gender:"Male",blood:"A+",fatherName:"Sanjeev Kapoor",motherName:"Nidhi Kapoor",phone:"9876501047",altPhone:"",address:"Kapoor Mansion, Sangoha",admDate:"2019-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s10",admNo:"GNSS/4/001",name:"Jasmeen Brar",cls:"4th",sec:"A",roll:"01",dob:"2015-01-09",gender:"Female",blood:"A+",fatherName:"Sukhwinder Brar",motherName:"Kulbir Kaur",phone:"9876501061",altPhone:"9876501062",address:"Brar Niwas, Sangoha",admDate:"2018-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s11",admNo:"GNSS/5/001",name:"Mankirat Kaur",cls:"5th",sec:"A",roll:"01",dob:"2014-02-18",gender:"Female",blood:"A+",fatherName:"Navdeep Singh",motherName:"Harpreet Kaur",phone:"9876501075",altPhone:"",address:"Singh Colony, Sangoha",admDate:"2017-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s12",admNo:"GNSS/6/001",name:"Dhruv Malhotra",cls:"6th",sec:"A",roll:"01",dob:"2013-05-06",gender:"Male",blood:"B+",fatherName:"Rohit Malhotra",motherName:"Neha Malhotra",phone:"9876501077",altPhone:"9876501078",address:"Malhotra Niwas, Sangoha",admDate:"2016-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s13",admNo:"GNSS/7/001",name:"Rajveer Gill",cls:"7th",sec:"A",roll:"01",dob:"2012-02-14",gender:"Male",blood:"B+",fatherName:"Gurjant Gill",motherName:"Harjeet Kaur",phone:"9876501055",altPhone:"",address:"Gill Farm, Sangoha Road",admDate:"2015-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s14",admNo:"GNSS/8/001",name:"Palak Grover",cls:"8th",sec:"A",roll:"01",dob:"2011-08-17",gender:"Female",blood:"AB-",fatherName:"Pawan Grover",motherName:"Kiran Grover",phone:"9876501065",altPhone:"9876501066",address:"Grover Colony, Sangoha",admDate:"2014-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s15",admNo:"GNSS/9/001",name:"Suryansh Kumar",cls:"9th",sec:"A",roll:"01",dob:"2010-11-03",gender:"Male",blood:"O+",fatherName:"Sunil Kumar",motherName:"Manju Kumar",phone:"9876501067",altPhone:"",address:"Kumar Niwas, Sangoha Ward 2",admDate:"2013-04-01",category:"OBC",religion:"Hindu",aadhaar:""},
  {id:"s16",admNo:"GNSS/10/001",name:"Kirandeep Kaur",cls:"10th",sec:"A",roll:"01",dob:"2009-08-22",gender:"Female",blood:"O+",fatherName:"Charanjit Singh",motherName:"Manjit Kaur",phone:"9876501079",altPhone:"",address:"Near Dera, Sangoha",admDate:"2012-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s17",admNo:"GNSS/11S/001",name:"Aryan Bhatt",cls:"11th-Sci",sec:"A",roll:"01",dob:"2008-11-14",gender:"Male",blood:"AB+",fatherName:"Shiv Bhatt",motherName:"Kalpana Bhatt",phone:"9876501081",altPhone:"9876501082",address:"Bhatt House, Sangoha",admDate:"2011-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s18",admNo:"GNSS/11C/001",name:"Srishti Rajput",cls:"11th-Com",sec:"A",roll:"01",dob:"2008-04-03",gender:"Female",blood:"B-",fatherName:"Narendra Rajput",motherName:"Usha Rajput",phone:"9876501083",altPhone:"",address:"Rajput Niwas, Sangoha",admDate:"2011-04-01",category:"General",religion:"Hindu",aadhaar:""},
  {id:"s19",admNo:"GNSS/12S/001",name:"Gurkirat Singh",cls:"12th-Sci",sec:"A",roll:"01",dob:"2007-01-27",gender:"Male",blood:"O-",fatherName:"Sukhdev Singh",motherName:"Navneet Kaur",phone:"9876501085",altPhone:"9876501086",address:"Sangoha Village Main Road",admDate:"2010-04-01",category:"General",religion:"Sikh",aadhaar:""},
  {id:"s20",admNo:"GNSS/12C/001",name:"Bhavna Luthra",cls:"12th-Com",sec:"A",roll:"01",dob:"2007-06-09",gender:"Female",blood:"A-",fatherName:"Suresh Luthra",motherName:"Anjali Luthra",phone:"9876501087",altPhone:"",address:"Luthra Bhawan, Sangoha",admDate:"2010-04-01",category:"General",religion:"Hindu",aadhaar:""},
];

const SEED_TEACHERS = [
  {id:"t1",empNo:"GNSS/TCH/001",name:"Mrs. Gurpreet Dhaliwal",gender:"Female",dob:"1978-04-15",phone:"9876600001",email:"gurpreet.dhaliwal@gnss.edu.in",qualification:"M.Ed, MA English",subjects:["English"],classInCharge:"10th",section:"A",designation:"Senior Teacher",admDate:"2005-06-01",address:"Karnal",experience:"18 years",salary:"45000"},
  {id:"t2",empNo:"GNSS/TCH/002",name:"Mr. Harinder Sharma",gender:"Male",dob:"1980-09-22",phone:"9876600002",email:"harinder.sharma@gnss.edu.in",qualification:"M.Sc Mathematics",subjects:["Mathematics"],classInCharge:"9th",section:"A",designation:"Senior Teacher",admDate:"2007-06-01",address:"Sangoha",experience:"16 years",salary:"43000"},
  {id:"t3",empNo:"GNSS/TCH/003",name:"Mrs. Neelam Rani",gender:"Female",dob:"1985-01-10",phone:"9876600003",email:"neelam.rani@gnss.edu.in",qualification:"B.Ed, B.Sc",subjects:["Science","Biology"],classInCharge:"8th",section:"A",designation:"Teacher",admDate:"2010-06-01",address:"Karnal",experience:"13 years",salary:"38000"},
  {id:"t4",empNo:"GNSS/TCH/004",name:"Mr. Sukhwinder Singh",gender:"Male",dob:"1975-06-30",phone:"9876600004",email:"sukhwinder@gnss.edu.in",qualification:"MA Hindi, B.Ed",subjects:["Hindi","Punjabi"],classInCharge:"7th",section:"A",designation:"Senior Teacher",admDate:"2001-06-01",address:"Sangoha",experience:"22 years",salary:"52000"},
  {id:"t5",empNo:"GNSS/TCH/005",name:"Mrs. Anita Verma",gender:"Female",dob:"1983-11-05",phone:"9876600005",email:"anita.verma@gnss.edu.in",qualification:"M.A History, B.Ed",subjects:["History","Social Science","Geography"],classInCharge:"6th",section:"A",designation:"Teacher",admDate:"2012-06-01",address:"Karnal",experience:"11 years",salary:"36000"},
  {id:"t6",empNo:"GNSS/TCH/006",name:"Mr. Rajeev Bhatia",gender:"Male",dob:"1979-03-18",phone:"9876600006",email:"rajeev.bhatia@gnss.edu.in",qualification:"MCA, B.Ed",subjects:["Computer Science"],classInCharge:"11th-Sci",section:"A",designation:"Teacher",admDate:"2008-06-01",address:"Karnal",experience:"15 years",salary:"42000"},
  {id:"t7",empNo:"GNSS/TCH/007",name:"Mrs. Sunita Kapoor",gender:"Female",dob:"1987-07-25",phone:"9876600007",email:"sunita.kapoor@gnss.edu.in",qualification:"M.Com, B.Ed",subjects:["Economics","Accountancy","Business Studies"],classInCharge:"12th-Com",section:"A",designation:"Teacher",admDate:"2014-06-01",address:"Sangoha",experience:"9 years",salary:"34000"},
  {id:"t8",empNo:"GNSS/TCH/008",name:"Mr. Amarjit Sidhu",gender:"Male",dob:"1990-12-02",phone:"9876600008",email:"amarjit.sidhu@gnss.edu.in",qualification:"B.P.Ed",subjects:["Physical Education"],classInCharge:"5th",section:"A",designation:"Teacher",admDate:"2018-06-01",address:"Sangoha",experience:"5 years",salary:"28000"},
  {id:"t9",empNo:"GNSS/TCH/009",name:"Mrs. Poonam Gupta",gender:"Female",dob:"1986-05-14",phone:"9876600009",email:"poonam.gupta@gnss.edu.in",qualification:"B.Ed, B.A",subjects:["English","Moral Science"],classInCharge:"Nursery",section:"A",designation:"Teacher",admDate:"2015-06-01",address:"Karnal",experience:"8 years",salary:"30000"},
  {id:"t10",empNo:"GNSS/TCH/010",name:"Mrs. Kiranjit Kaur",gender:"Female",dob:"1989-08-19",phone:"9876600010",email:"kiranjit.kaur@gnss.edu.in",qualification:"B.Ed, B.A",subjects:["Art & Craft","Music"],classInCharge:"LKG",section:"A",designation:"Teacher",admDate:"2016-06-01",address:"Sangoha",experience:"7 years",salary:"29000"},
];

const SEED_STAFF = [
  {id:"st1",empNo:"GNSS/STF/001",name:"Dr. Balwinder Singh",role:"Principal",gender:"Male",dob:"1968-03-10",phone:"9876700001",email:"principal@gnss.edu.in",admDate:"1995-06-01",address:"Karnal City",qualification:"Ph.D Education",salary:"85000",customFields:{}},
  {id:"st2",empNo:"GNSS/STF/002",name:"Mrs. Simran Kohli",role:"Vice Principal",gender:"Female",dob:"1972-07-22",phone:"9876700002",email:"vp@gnss.edu.in",admDate:"2000-06-01",address:"Sangoha",qualification:"M.Ed",salary:"65000",customFields:{}},
  {id:"st3",empNo:"GNSS/STF/003",name:"Mr. Ramesh Chand",role:"Accountant",gender:"Male",dob:"1978-11-15",phone:"9876700003",email:"accounts@gnss.edu.in",admDate:"2006-06-01",address:"Sangoha",qualification:"M.Com, CA Inter",salary:"38000",customFields:{}},
  {id:"st4",empNo:"GNSS/STF/004",name:"Mrs. Preeti Nanda",role:"Librarian",gender:"Female",dob:"1980-02-28",phone:"9876700004",email:"library@gnss.edu.in",admDate:"2010-06-01",address:"Karnal",qualification:"M.Lib Sc",salary:"32000",customFields:{}},
  {id:"st5",empNo:"GNSS/STF/005",name:"Mr. Gurmail Singh",role:"Security Guard",gender:"Male",dob:"1975-06-05",phone:"9876700005",email:"",admDate:"2008-06-01",address:"Sangoha",qualification:"8th Pass",salary:"15000",customFields:{}},
  {id:"st6",empNo:"GNSS/STF/006",name:"Mrs. Kamla Devi",role:"Sweeper",gender:"Female",dob:"1980-09-12",phone:"9876700006",email:"",admDate:"2012-06-01",address:"Sangoha",qualification:"5th Pass",salary:"12000",customFields:{}},
];

const SEED_ANNOUNCEMENTS = [
  {id:"a1",title:"Diwali Holidays",type:"Holiday",date:"2025-10-20",endDate:"2025-10-22",description:"School will remain closed from Oct 20–22 for Diwali celebrations. Classes resume October 23rd.",pinned:true,target:"All Classes",createdAt:"2025-10-10"},
  {id:"a2",title:"Annual Sports Day",type:"Sports",date:"2025-11-10",endDate:"",description:"Annual Sports Day on November 10th at 9:00 AM on the school ground. All students must wear sports uniform. Parents cordially invited.",pinned:true,target:"All Classes",createdAt:"2025-10-15"},
  {id:"a3",title:"Parent-Teacher Meeting",type:"PTM",date:"2025-11-08",endDate:"",description:"PTM on Saturday, November 8th from 9:00 AM to 1:00 PM. Parents must collect the Progress Report. Meeting is mandatory.",pinned:false,target:"All Classes",createdAt:"2025-10-20"},
  {id:"a4",title:"Mid-Term Examinations",type:"Exam",date:"2025-10-28",endDate:"2025-11-04",description:"Mid-term exams begin October 28th. Timetable issued separately. Students must bring admit cards.",pinned:false,target:"6th–12th",createdAt:"2025-10-12"},
];

const SEED_CUSTOM_FIELD_DEFS = [
  {id:"cf1",label:"Emergency Contact",type:"text",placeholder:"Name & Phone"},
  {id:"cf2",label:"Aadhaar Number",type:"text",placeholder:"XXXX-XXXX-XXXX"},
  {id:"cf3",label:"PAN Number",type:"text",placeholder:"XXXXX0000X"},
];

// ───────── DATE HELPERS ─────────
const today = new Date();

const fmtDate = (d) =>
  (d instanceof Date ? d : new Date(d))
    .toISOString()
    .split("T")[0];

const todayStr = fmtDate(today);

const weekStart = (() => {
  const d = new Date(today);
  d.setDate(today.getDate() - today.getDay() + 1);
  return d;
})();

const WEEK_DATES = Array.from({ length: 6 }, (_, i) => {
  const d = new Date(weekStart);
  d.setDate(weekStart.getDate() + i);
  return fmtDate(d);
});

function seedAttendance(students) {
  const att = {};

  WEEK_DATES.forEach((d) => {
    att[d] = {};

    students.forEach((s) => {
      const r = Math.random();
      att[d][s.id] = r > 0.12 ? "P" : r > 0.06 ? "A" : "L";
    });
  });

  return att;
}

/* ═══════════════════════════════════════════════════════════════
   TINY UI PRIMITIVES
═══════════════════════════════════════════════════════════════ */
const AV_COLORS = ["#1e3a5f","#7c3aed","#065f46","#9a3412","#1e40af","#6b21a8","#0f766e","#b45309","#be185d","#0369a1"];
const Avatar = ({name="?",size=38}) => {
  const c = AV_COLORS[name.charCodeAt(0)%AV_COLORS.length];
  const initials = name.trim().split(" ").filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join("");
  return <div style={{width:size,height:size,borderRadius:"50%",background:c,display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontWeight:800,fontSize:size*.36,flexShrink:0,fontFamily:"'DM Sans',sans-serif"}}>{initials}</div>;
};

const Tag = ({label,color="#1e3a5f",bg="#dbeafe"}) => (
  <span style={{display:"inline-block",padding:"2px 8px",borderRadius:20,background:bg,color,fontSize:11,fontWeight:700,fontFamily:"'DM Sans',sans-serif",whiteSpace:"nowrap"}}>{label}</span>
);

const Ring = ({pct=0,size=44,sw=4}) => {
  const r=(size-sw*2)/2,c=2*Math.PI*r;
  const color = pct>=75?"#16a34a":pct>=50?"#d97706":"#dc2626";
  return (
    <svg width={size} height={size} style={{transform:"rotate(-90deg)",flexShrink:0}}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={sw}/>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={sw}
        strokeDasharray={c} strokeDashoffset={c-c*pct/100} strokeLinecap="round"
        style={{transition:"stroke-dashoffset .6s ease"}}/>
    </svg>
  );
};

/* ─── Icon SVGs ──────────────────────────────────────────────── */
const IC = {
  dashboard: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>,
  students: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>,
  teachers: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>,
  staff: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 10-16 0"/><path d="M12 12v9"/></svg>,
  attend: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>,
  report: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
  announce: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>,
  plus: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>,
  edit: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
  trash: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>,
  close: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
  send: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>,
  cal: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
  pin: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>,
  warn: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  cog: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>,
  eye: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>,
  wa: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>,
};
const Icon = ({n,s=17}) => <span style={{width:s,height:s,display:"inline-flex",flexShrink:0}}>{IC[n]}</span>;

/* ─── Form Controls ──────────────────────────────────────────── */
const F = {
  wrap: ({label,children,full}) => (
    <div style={{display:"flex",flexDirection:"column",gap:4,gridColumn:full?"1/-1":""}}>
      {label&&<label style={{fontSize:11,fontWeight:700,color:"#64748b",textTransform:"uppercase",letterSpacing:".05em"}}>{label}</label>}
      {children}
    </div>
  ),
  input: ({label,full,...p}) => (
    <F.wrap label={label} full={full}>
      <input {...p} className="f-inp" style={{padding:"8px 12px",border:"1.5px solid #e2e8f0",borderRadius:8,fontSize:13.5,fontFamily:"'DM Sans',sans-serif",background:"#f8fafc",color:"#0f172a",outline:"none",...(p.style||{})}}/>
    </F.wrap>
  ),
  sel: ({label,full,children,...p}) => (
    <F.wrap label={label} full={full}>
      <select {...p} className="f-inp" style={{padding:"8px 12px",border:"1.5px solid #e2e8f0",borderRadius:8,fontSize:13.5,fontFamily:"'DM Sans',sans-serif",background:"#f8fafc",color:"#0f172a",outline:"none",cursor:"pointer",...(p.style||{})}}>{children}</select>
    </F.wrap>
  ),
  text: ({label,full,...p}) => (
    <F.wrap label={label} full={full}>
      <textarea {...p} className="f-inp" style={{padding:"8px 12px",border:"1.5px solid #e2e8f0",borderRadius:8,fontSize:13.5,fontFamily:"'DM Sans',sans-serif",background:"#f8fafc",color:"#0f172a",outline:"none",resize:"vertical",minHeight:72,...(p.style||{})}}/>
    </F.wrap>
  ),
};

/* ─── Modal wrapper ──────────────────────────────────────────── */
const Modal = ({onClose,children,wide}) => (
  <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(15,23,42,.55)",zIndex:9000,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:"#fff",borderRadius:20,width:"100%",maxWidth:wide?780:520,maxHeight:"93vh",overflowY:"auto",boxShadow:"0 30px 80px rgba(0,0,0,.3)"}}>
      {children}
    </div>
  </div>
);

const MHead = ({title,sub,onClose}) => (
  <div style={{padding:"22px 26px 16px",borderBottom:"1px solid #f1f5f9",position:"sticky",top:0,background:"#fff",zIndex:10,borderRadius:"20px 20px 0 0",display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12}}>
    <div>
      <div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,color:"#0f172a"}}>{title}</div>
      {sub&&<div style={{fontSize:12,color:"#94a3b8",fontWeight:600,marginTop:2}}>{sub}</div>}
    </div>
    <button onClick={onClose} style={{background:"#f1f5f9",border:"none",borderRadius:8,padding:7,cursor:"pointer",display:"flex",color:"#64748b"}}><Icon n="close" s={16}/></button>
  </div>
);

const MFoot = ({onClose,onSave,saveLabel="Save",danger,onDanger,dangerLabel}) => (
  <div style={{padding:"14px 26px 22px",borderTop:"1px solid #f1f5f9",display:"flex",gap:10}}>
    <button onClick={onSave} className="btn-p" style={{flex:1}}>{saveLabel}</button>
    {danger&&<button onClick={onDanger} className="btn-d">{dangerLabel}</button>}
    <button onClick={onClose} className="btn-g">Cancel</button>
  </div>
);


/* ═══════════════════════════════════════════════════════════════
   AUTH HELPERS + LOGIN PAGE
═══════════════════════════════════════════════════════════════ */
const cleanName = (name = "USER") =>
  String(name)
    .trim()
    .split(" ")[0]
    .toUpperCase()
    .replace(/[^A-Z]/g, "") || "USER";

const getDobPart = (dob) => {
  if (!dob) return "0000";

  const d = new Date(dob);
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");

  return day + month;
};

const generateUniqueUsername = async (name, dob) => {
  const namePart = cleanName(name);
  const dobPart = getDobPart(dob);
  const base = `GNSSS_${namePart}_${dobPart}`;

  const snap = await getDoc(doc(db, COLLECTIONS.usernames, base));

  if (!snap.exists()) return base;

  return `${base}_${Date.now().toString(36).toUpperCase()}`;
};



function LoginPage() {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState("staff");
  const [linkIdentifier, setLinkIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const isSignup = mode === "signup";

  const validatePassword = (pwd) =>
    /^(?=.*[A-Z])(?=.*[!@#$%^&*(),.?":{}|<>]).{8,}$/.test(pwd);

  const handleForgotPassword = async () => {
    setMessage("");

    if (!email) {
      setMessage("Please enter your email first.");
      return;
    }

    try {
      setBusy(true);
      await sendPasswordResetEmail(auth, email);
      setMessage("Password reset link sent to your email ✅");
    } catch (error) {
      console.error("Forgot password error:", error);
      setMessage(error.message || "Could not send reset email.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setMessage("");

    if (!email || !password || (isSignup && !name.trim())) {
      setMessage("Please fill all required fields.");
      return;
    }

    try {
      setBusy(true);

      if (isSignup) {
        if (!dob) {
          setMessage("Please select DOB.");
          return;
        }

        if (!validatePassword(password)) {
          setMessage("Password must be 8+ chars, include 1 capital & 1 special character.");
          return;
        }

        if ((accountType === "student" || accountType === "parent") && !linkIdentifier.trim()) {
          setMessage("Please enter the Student ID / Admission No. to link this account.");
          return;
        }

        const cred = await createUserWithEmailAndPassword(auth, email, password);
        const username = await generateUniqueUsername(name, dob);

        await updateProfile(cred.user, { displayName: name });

        await setDoc(doc(db, COLLECTIONS.users, cred.user.uid), {
          uid: cred.user.uid,
          name,
          email,
          username,
          dob,
          role: accountType,
          linkedStudentId: accountType === "student" ? linkIdentifier.trim() : "",
          childStudentId: accountType === "parent" ? linkIdentifier.trim() : "",
          school: SCHOOL.short,
          createdAt: new Date().toISOString(),
        });

        await setDoc(doc(db, COLLECTIONS.usernames, username), {
          uid: cred.user.uid,
          email,
          createdAt: new Date().toISOString(),
        });

        setMessage(`Account created. Username: ${username}`);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (error) {
      console.error("Auth error:", error);
      setMessage(error.message || "Login failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell" style={{minHeight:"100vh",display:"grid",gridTemplateColumns:"1.05fr .95fr",background:"linear-gradient(135deg,#eff6ff 0%,#f8fafc 52%,#fef3c7 100%)",fontFamily:"'DM Sans',sans-serif"}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700;800&family=DM+Sans:wght@300;400;500;600;700;800&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        .auth-input{color:#0f172a!important;background:#ffffff!important;caret-color:#1e3a5f!important;-webkit-text-fill-color:#0f172a!important;}
        .auth-input::placeholder{color:#94a3b8!important;-webkit-text-fill-color:#94a3b8!important;opacity:1;}
        .auth-input:focus{border-color:#1e3a5f!important;background:#fff!important;color:#0f172a!important;-webkit-text-fill-color:#0f172a!important;box-shadow:0 0 0 4px rgba(37,99,235,.10)}
        input.auth-input:-webkit-autofill{-webkit-text-fill-color:#0f172a!important;box-shadow:0 0 0 1000px #ffffff inset!important;}
        @media(max-width:900px){.auth-shell{grid-template-columns:1fr!important}.auth-left{display:none!important}}
      `}</style>

      <section className="auth-left" style={{padding:"56px",display:"flex",flexDirection:"column",justifyContent:"space-between"}}>
        <div>
          <div style={{display:"inline-flex",alignItems:"center",gap:10,background:"#fff",border:"1px solid #e2e8f0",borderRadius:16,padding:"10px 14px",boxShadow:"0 10px 30px rgba(15,23,42,.06)"}}>
            <div style={{width:42,height:42,borderRadius:12,background:"linear-gradient(135deg,#1e3a5f,#2563eb)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:22}}>🏫</div>
            <div>
              <div style={{fontFamily:"'Playfair Display',serif",fontWeight:800,color:"#0f172a",fontSize:15}}>{SCHOOL.name}</div>
              <div style={{fontSize:11,fontWeight:700,color:"#64748b"}}>{SCHOOL.city} · {SCHOOL.affiliation}</div>
            </div>
          </div>

          <div style={{marginTop:76,maxWidth:560}}>
            <div style={{fontSize:12,fontWeight:800,color:"#2563eb",letterSpacing:".12em",textTransform:"uppercase",marginBottom:12}}>School Management Portal</div>
            <h1 style={{fontFamily:"'Playfair Display',serif",fontSize:54,lineHeight:1.04,color:"#0f172a",letterSpacing:"-.03em"}}>Manage students, teachers and attendance from one secure dashboard.</h1>
            <p style={{fontSize:16,lineHeight:1.7,color:"#64748b",fontWeight:600,marginTop:20}}>
              Login to access the GNSS admin panel.
            </p>
          </div>
        </div>

        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12,maxWidth:620}}>
          {[["Students","🎓"],["Teachers","👨‍🏫"],["Reports","📊"]].map(([label,icon])=>(
            <div key={label} style={{background:"rgba(255,255,255,.76)",border:"1px solid #e2e8f0",borderRadius:16,padding:16,boxShadow:"0 8px 26px rgba(15,23,42,.05)"}}>
              <div style={{fontSize:23,marginBottom:8}}>{icon}</div>
              <div style={{fontWeight:800,color:"#0f172a",fontSize:13}}>{label}</div>
              <div style={{fontSize:11,color:"#94a3b8",fontWeight:700,marginTop:2}}>GNSS Module</div>
            </div>
          ))}
        </div>
      </section>

      <section style={{display:"flex",alignItems:"center",justifyContent:"center",padding:32}}>
        <form onSubmit={submit} style={{width:"100%",maxWidth:440,background:"#fff",border:"1px solid #e2e8f0",borderRadius:24,padding:30,boxShadow:"0 28px 80px rgba(15,23,42,.16)"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,marginBottom:24}}>
            <div>
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:28,fontWeight:800,color:"#0f172a"}}>
                {isSignup ? "Create Account" : "Welcome 🙏🏻"}
              </div>
              <div style={{fontSize:13,color:"#64748b",fontWeight:700,marginTop:3}}>
                {isSignup ? "Signup creates username from name and DOB" : "Login to continue to dashboard"}
              </div>
            </div>
            <div style={{width:48,height:48,borderRadius:16,background:"#eff6ff",display:"flex",alignItems:"center",justifyContent:"center",fontSize:22}}>🔐</div>
          </div>

          {isSignup && (
            <>
              <label style={{display:"block",marginBottom:14}}>
                <span style={{display:"block",fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>Full Name</span>
                <input className="auth-input" value={name} onChange={(e)=>setName(e.target.value)} placeholder="e.g. Prabhat Sharma" style={{width:"100%",padding:"12px 14px",border:"1.5px solid #e2e8f0",borderRadius:11,fontSize:14,fontFamily:"'DM Sans',sans-serif",fontWeight:600,outline:"none"}} />
              </label>

              <label style={{display:"block",marginBottom:14}}>
                <span style={{display:"block",fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>Date of Birth</span>
                <input className="auth-input" type="date" value={dob} onChange={(e)=>setDob(e.target.value)} style={{width:"100%",padding:"12px 14px",border:"1.5px solid #e2e8f0",borderRadius:11,fontSize:14,fontFamily:"'DM Sans',sans-serif",fontWeight:600,outline:"none"}} />
              </label>

              <label style={{display:"block",marginBottom:14}}>
                <span style={{display:"block",fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>Account Type</span>
                <select className="auth-input" value={accountType} onChange={(e)=>setAccountType(e.target.value)} style={{width:"100%",padding:"12px 14px",border:"1.5px solid #e2e8f0",borderRadius:11,fontSize:14,fontFamily:"'DM Sans',sans-serif",fontWeight:600,outline:"none"}}>
                  <option value="staff">Staff Request</option>
                  <option value="student">Student</option>
                  <option value="parent">Parent</option>
                </select>
              </label>

              {(accountType === "student" || accountType === "parent") && (
                <label style={{display:"block",marginBottom:14}}>
                  <span style={{display:"block",fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>{accountType === "student" ? "Student ID / Admission No." : "Child Student ID / Admission No."}</span>
                  <input className="auth-input" value={linkIdentifier} onChange={(e)=>setLinkIdentifier(e.target.value)} placeholder="e.g. s1 or GNSS/NUR/001" style={{width:"100%",padding:"12px 14px",border:"1.5px solid #e2e8f0",borderRadius:11,fontSize:14,fontFamily:"'DM Sans',sans-serif",fontWeight:600,outline:"none"}} />
                </label>
              )}
            </>
          )}

          <label style={{display:"block",marginBottom:14}}>
            <span style={{display:"block",fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>Email</span>
            <input className="auth-input" type="email" value={email} onChange={(e)=>setEmail(e.target.value)} placeholder="admin@gnss.edu.in" style={{width:"100%",padding:"12px 14px",border:"1.5px solid #e2e8f0",borderRadius:11,fontSize:14,fontFamily:"'DM Sans',sans-serif",fontWeight:600,outline:"none"}} />
          </label>

          <label style={{display:"block",marginBottom:18}}>
            <span style={{display:"block",fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>Password</span>
            <input className="auth-input" type="password" value={password} onChange={(e)=>setPassword(e.target.value)} placeholder="8+ chars, 1 capital, 1 special character" style={{width:"100%",padding:"12px 14px",border:"1.5px solid #e2e8f0",borderRadius:11,fontSize:14,fontFamily:"'DM Sans',sans-serif",fontWeight:600,outline:"none"}}/>
          </label>


          {!isSignup && (
            <button
              type="button"
              onClick={handleForgotPassword}
              disabled={busy}
              style={{width:"100%",border:"1.5px solid #e2e8f0",borderRadius:12,padding:"11px 16px",background:"#f8fafc",color:"#2563eb",fontWeight:800,fontSize:12,cursor:busy?"not-allowed":"pointer",marginBottom:12,fontFamily:"'DM Sans',sans-serif",marginTop:-6}}
            >
              🔐 Forgot Password?
            </button>
          )}


          {message && (
            <div style={{background:message.includes("created")?"#ecfdf5":"#fef2f2",border:`1px solid ${message.includes("created")?"#bbf7d0":"#fecaca"}`,color:message.includes("created")?"#065f46":"#991b1b",borderRadius:12,padding:"10px 12px",fontSize:12,fontWeight:700,lineHeight:1.5,marginBottom:14}}>
              {message}
            </div>
          )}

          <button disabled={busy} type="submit" style={{width:"100%",border:"none",borderRadius:12,padding:"13px 16px",background:"linear-gradient(135deg,#1e3a5f,#2563eb)",color:"#fff",fontWeight:800,fontSize:14,fontFamily:"'DM Sans',sans-serif",cursor:busy?"not-allowed":"pointer",opacity:busy ? .75 : 1,boxShadow:"0 12px 26px rgba(37,99,235,.28)"}}>
            {busy ? "Please wait..." : isSignup ? "Create Account" : "Login"}
          </button>

          <button type="button" onClick={()=>{setMode(isSignup?"login":"signup");setMessage("");}} style={{width:"100%",border:"1.5px solid #e2e8f0",borderRadius:12,padding:"11px 16px",background:"#f8fafc",color:"#475569",fontWeight:800,fontSize:13,fontFamily:"'DM Sans',sans-serif",cursor:"pointer",marginTop:10}}>
            {isSignup ? "Already have an account? Login" : "Create account"}
          </button>
        </form>
      </section>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ROOT APP
═══════════════════════════════════════════════════════════════ */
export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [loaded, setLoaded] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);

  // ── Data state ──
  const [students, setStudents]       = useState([]);
  const [teachers, setTeachers]       = useState([]);
  const [staff, setStaff]             = useState([]);
  const [attendance, setAttendance]   = useState({});
  const [teacherAttendance, setTeacherAttendance] = useState({});
  const [staffAttendance, setStaffAttendance] = useState({});
  const [examResults, setExamResults] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [cfDefs, setCfDefs]           = useState([]); // custom field definitions for staff

  // ── Firebase Auth listener ──
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);

      if (user) {
        try {
          const profileSnap = await getDoc(doc(db, COLLECTIONS.users, user.uid));
          setUserProfile(profileSnap.exists() ? profileSnap.data() : {
            uid: user.uid,
            name: user.displayName || "School Admin",
            email: user.email,
            username: user.email?.split("@")[0] || "staff",
            role: "staff",
            linkedStudentId: "",
            childStudentId: "",
          });
        } catch (error) {
          console.error("Profile load failed:", error);
          setUserProfile({ name: user.displayName || "School Admin", email: user.email, username: "staff", role: "staff" });
        }
      } else {
        setUserProfile(null);
        setLoaded(false);
      }

      setAuthReady(true);
    });

    return unsub;
  }, []);

  // ── Load from Firebase DB ──
  useEffect(() => {
    if (!currentUser) return;

    const loadData = async () => {
      try {
        const studentsData = await readCollection(COLLECTIONS.students);
        const teachersData = await readCollection(COLLECTIONS.teachers);
        const staffData = await readCollection(COLLECTIONS.staff);
        const announcementsData = await readCollection(COLLECTIONS.announcements);
        const cfData = await readCollection(COLLECTIONS.customFields);
        const attendanceData = await readCollection(COLLECTIONS.attendance);
        const teacherAttendanceData = await readCollection(COLLECTIONS.teacherAttendance);
        const staffAttendanceData = await readCollection(COLLECTIONS.staffAttendance);
        const examResultsData = await readCollection(COLLECTIONS.examResults);

        const initialStudents = studentsData.length ? studentsData : await syncCollection(COLLECTIONS.students, SEED_STUDENTS);
        const initialTeachers = teachersData.length ? teachersData : await syncCollection(COLLECTIONS.teachers, SEED_TEACHERS);
        const initialStaff = staffData.length ? staffData : await syncCollection(COLLECTIONS.staff, SEED_STAFF);
        const initialAnnouncements = announcementsData.length ? announcementsData : await syncCollection(COLLECTIONS.announcements, SEED_ANNOUNCEMENTS);
        const initialCfDefs = cfData.length ? cfData : await syncCollection(COLLECTIONS.customFields, SEED_CUSTOM_FIELD_DEFS);

        const attendanceObj = attendanceDocsToMap(attendanceData);
        const teacherAttendanceObj = attendanceDocsToMap(teacherAttendanceData);
        const staffAttendanceObj = attendanceDocsToMap(staffAttendanceData);

        const initialAttendance = Object.keys(attendanceObj).length
          ? attendanceObj
          : await syncAttendance(seedAttendance(initialStudents));

        setStudents(initialStudents);
        setTeachers(initialTeachers);
        setStaff(initialStaff);
        setAnnouncements(initialAnnouncements);
        setCfDefs(initialCfDefs);
        setAttendance(initialAttendance);
        setTeacherAttendance(teacherAttendanceObj);
        setStaffAttendance(staffAttendanceObj);
        setExamResults(examResultsData);
      } catch (error) {
        console.error("Firebase load failed. Using seed data locally:", error);
        setStudents(SEED_STUDENTS);
        setTeachers(SEED_TEACHERS);
        setStaff(SEED_STAFF);
        setAnnouncements(SEED_ANNOUNCEMENTS);
        setCfDefs(SEED_CUSTOM_FIELD_DEFS);
        setAttendance(seedAttendance(SEED_STUDENTS));
        setTeacherAttendance({});
        setStaffAttendance({});
        setExamResults([]);
      } finally {
        setLoaded(true);
      }
    };

    loadData();
  }, [currentUser]);

  // ── Realtime profile/list listeners ──
  // These listeners keep the admin/global lists updated automatically whenever
  // any student, teacher, or staff user adds or edits their own information.
  useEffect(() => {
    if (!currentUser) return;

    const mapDocs = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    const unsubStudents = onSnapshot(collection(db, COLLECTIONS.students), (snap) => {
      setStudents(mapDocs(snap));
    }, (error) => console.error("Students realtime listener failed:", error));

    const unsubTeachers = onSnapshot(collection(db, COLLECTIONS.teachers), (snap) => {
      setTeachers(mapDocs(snap));
    }, (error) => console.error("Teachers realtime listener failed:", error));

    const unsubStaff = onSnapshot(collection(db, COLLECTIONS.staff), (snap) => {
      setStaff(mapDocs(snap));
    }, (error) => console.error("Staff realtime listener failed:", error));

    return () => {
      unsubStudents();
      unsubTeachers();
      unsubStaff();
    };
  }, [currentUser]);

  // ── Firebase persist helpers ──
  const saveStudents = useCallback(async (data) => {
    try {
      const rowsWithMeta = applyProfileMeta(data, students, currentUser, userProfile);
      console.log("Saving global students to Firebase:", rowsWithMeta);
      const saved = await syncCollection(COLLECTIONS.students, rowsWithMeta);
      setStudents(saved);
      console.log("Students save success:", saved);
    } catch (error) {
      console.error("Students save failed:", error);
      alert("Students save failed: " + error.message);
    }
  }, [students, currentUser, userProfile]);

  const saveTeachers = useCallback(async (data) => {
    try {
      const rowsWithMeta = applyProfileMeta(data, teachers, currentUser, userProfile);
      console.log("Saving global teachers to Firebase:", rowsWithMeta);
      const saved = await syncCollection(COLLECTIONS.teachers, rowsWithMeta);
      setTeachers(saved);
      console.log("Teachers save success:", saved);
    } catch (error) {
      console.error("Teachers save failed:", error);
      alert("Teachers save failed: " + error.message);
    }
  }, [teachers, currentUser, userProfile]);

  const saveStaff = useCallback(async (data) => {
    try {
      const rowsWithMeta = applyProfileMeta(data, staff, currentUser, userProfile);
      console.log("Saving global staff to Firebase:", rowsWithMeta);
      const saved = await syncCollection(COLLECTIONS.staff, rowsWithMeta);
      setStaff(saved);
      console.log("Staff save success:", saved);
    } catch (error) {
      console.error("Staff save failed:", error);
      alert("Staff save failed: " + error.message);
    }
  }, [staff, currentUser, userProfile]);

  const saveAttendance = useCallback(async (data) => {
    try {
      console.log("Saving attendance to Firebase:", data);
      await syncAttendance(data);
      setAttendance(data);
      console.log("Attendance save success");
    } catch (error) {
      console.error("Attendance save failed:", error);
      alert("Attendance save failed: " + error.message);
    }
  }, []);

  const saveTeacherAttendance = useCallback(async (data) => {
    try {
      await syncAttendanceCollection(COLLECTIONS.teacherAttendance, data);
      setTeacherAttendance(data);
      console.log("Teacher attendance save success");
    } catch (error) {
      console.error("Teacher attendance save failed:", error);
      alert("Teacher attendance save failed: " + error.message);
    }
  }, []);

  const saveStaffAttendance = useCallback(async (data) => {
    try {
      await syncAttendanceCollection(COLLECTIONS.staffAttendance, data);
      setStaffAttendance(data);
      console.log("Staff attendance save success");
    } catch (error) {
      console.error("Staff attendance save failed:", error);
      alert("Staff attendance save failed: " + error.message);
    }
  }, []);

  const saveExamResults = useCallback(async (data) => {
    try {
      const rowsWithMeta = applyProfileMeta(data, examResults, currentUser, userProfile);
      console.log("Saving global exam results to Firebase:", rowsWithMeta);
      const saved = await syncCollection(COLLECTIONS.examResults, rowsWithMeta);
      setExamResults(saved);
      console.log("Exam results save success:", saved);
    } catch (error) {
      console.error("Exam results save failed:", error);
      alert("Exam results save failed: " + error.message);
    }
  }, [examResults, currentUser, userProfile]);

  const saveAnnouncements = useCallback(async (data) => {
    try {
      console.log("Saving announcements to Firebase:", data);
      const saved = await syncCollection(COLLECTIONS.announcements, data);
      setAnnouncements(saved);
      console.log("Announcements save success:", saved);
    } catch (error) {
      console.error("Announcements save failed:", error);
      alert("Announcements save failed: " + error.message);
    }
  }, []);

  const saveCfDefs = useCallback(async (data) => {
    try {
      console.log("Saving custom fields to Firebase:", data);
      const saved = await syncCollection(COLLECTIONS.customFields, data);
      setCfDefs(saved);
      console.log("Custom fields save success:", saved);
    } catch (error) {
      console.error("Custom fields save failed:", error);
      alert("Custom fields save failed: " + error.message);
    }
  }, []);

  const logAction = useCallback(async (action, details = {}) => {
    try {
      await setDoc(doc(collection(db, COLLECTIONS.auditLogs)), {
        action,
        details,
        actorUid: currentUser?.uid || "unknown",
        actorEmail: currentUser?.email || userProfile?.email || "unknown",
        actorName: userProfile?.name || currentUser?.displayName || "School Admin",
        createdAt: serverTimestamp(),
        createdAtIso: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Audit log failed:", error);
    }
  }, [currentUser, userProfile]);


  const exportEnterpriseBackup = useCallback(async () => {
    const payload = {
      meta: {
        school: SCHOOL,
        enterprise: ENTERPRISE,
        exportedAt: new Date().toISOString(),
        exportedBy: currentUser?.email || "unknown",
      },
      students,
      teachers,
      staff,
      attendance,
      teacherAttendance,
      staffAttendance,
      examResults,
      announcements,
      customFields: cfDefs,
    };

    downloadJsonFile(`gnss_enterprise_backup_${new Date().toISOString().slice(0,10)}.json`, payload);
    await logAction("Enterprise backup exported", {
      counts: {
        students: students.length,
        teachers: teachers.length,
        staff: staff.length,
        examResults: examResults.length,
        announcements: announcements.length,
      },
    });
  }, [students, teachers, staff, attendance, teacherAttendance, staffAttendance, examResults, announcements, cfDefs, currentUser, logAction]);

  // ── Attendance helpers ──
  const markAtt = async (sid, date, status) => {
    const role = String(userProfile?.role || "staff").toLowerCase();
    const student = students.find((s) => String(s.id) === String(sid));
    const allowed = roleIsElevated(role) || (role === "teacher" && teacherCanManageStudentRecord(student, teachers, userProfile, currentUser));
    if (!allowed) {
      alert("Not allowed. Student attendance can be updated only by the allotted class teacher, principal, or admin.");
      return;
    }
    const next = { ...attendance, [date]: { ...(attendance[date] || {}), [sid]: status } };
    await saveAttendance(next);
    await logAction("Student attendance marked", { sid, date, status });
  };

  const markTeacherAtt = async (id, date, status) => {
    const role = String(userProfile?.role || "staff").toLowerCase();
    if (!roleIsElevated(role)) {
      alert("Not allowed. Teacher attendance can be updated only by principal or admin.");
      return;
    }
    const next = { ...teacherAttendance, [date]: { ...(teacherAttendance[date] || {}), [id]: status } };
    await saveTeacherAttendance(next);
    await logAction("Teacher attendance marked", { id, date, status });
  };

  const markStaffAtt = async (id, date, status) => {
    const role = String(userProfile?.role || "staff").toLowerCase();
    if (!roleIsElevated(role)) {
      alert("Not allowed. Staff attendance can be updated only by principal or admin.");
      return;
    }
    const next = { ...staffAttendance, [date]: { ...(staffAttendance[date] || {}), [id]: status } };
    await saveStaffAttendance(next);
    await logAction("Staff attendance marked", { id, date, status });
  };

  const handleLogout = async () => {
    await signOut(auth);
    setTab("dashboard");
  };

  if (!authReady) return (
    <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100vh",background:"#f1f5f9",flexDirection:"column",gap:16}}>
      <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:"#1e3a5f"}}>🏫 Loading GNSS…</div>
      <div style={{fontSize:13,color:"#94a3b8",fontFamily:"'DM Sans',sans-serif"}}>Checking secure session</div>
    </div>
  );

  if (!currentUser) return <LoginPage />;

  if (!loaded) return (
    <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100vh",background:"#f1f5f9",flexDirection:"column",gap:16}}>
      <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:"#1e3a5f"}}>🏫 Loading GNSS…</div>
      <div style={{fontSize:13,color:"#94a3b8",fontFamily:"'DM Sans',sans-serif"}}>Connecting to database</div>
    </div>
  );

  const userRole = String(userProfile?.role || "staff").toLowerCase();
  const isAdmin = roleIsElevated(userRole);
  const isTeacher = userRole === "teacher";
  const canManagePeople = isAdmin || isTeacher;
  const canAccess = ROLE_PERMISSIONS;

  const NAV = [
    {id:"dashboard",label:"Dashboard",icon:"dashboard"},
    {id:"myprofile",label:"My Information",icon:"staff"},
    ...(canManagePeople ? [{id:"students",label:"Students",icon:"students"}] : []),
    ...(isAdmin ? [{id:"teachers",label:"Teachers",icon:"teachers"}] : []),
    ...(isAdmin ? [{id:"staff",label:"Staff",icon:"staff"}] : []),
    ...(((canAccess[userRole] || []).includes("attendance")) ? [{id:"attendance",label:"Attendance",icon:"attend"}] : []),
    ...(((canAccess[userRole] || []).includes("results")) ? [{id:"results",label:"Exam Results",icon:"report"}] : []),
    ...(isAdmin ? [{id:"reports",label:"Reports",icon:"report"}] : []),
    {id:"announcements",label:"Announcements",icon:"announce"},
    ...(isAdmin ? [{id:"admin",label:"Admin Panel",icon:"cog"}] : []),
    ...(isAdmin ? [{id:"enterprise",label:"Enterprise",icon:"cog"}] : []),
    {id:"settings",label:"Settings",icon:"cog"},
  ];

  const PROPS = { students, teachers, staff, attendance, teacherAttendance, staffAttendance, examResults, announcements, cfDefs, userProfile, currentUser,
    saveStudents, saveTeachers, saveStaff, saveAttendance, saveTeacherAttendance, saveStaffAttendance, saveExamResults, saveAnnouncements, saveCfDefs, markAtt, markTeacherAtt, markStaffAtt, logAction, exportEnterpriseBackup };

  return (
    <div style={{display:"flex",minHeight:"100vh",background:"#f1f5f9",fontFamily:"'DM Sans',sans-serif"}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700;800&family=DM+Sans:wght@300;400;500;600;700;800&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:5px}::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:10px}
        .f-inp:focus{border-color:#1e3a5f!important;background:#fff!important}
        .btn-p{background:linear-gradient(135deg,#1e3a5f,#2563eb);color:#fff;border:none;padding:10px 20px;border-radius:9px;cursor:pointer;font-family:'DM Sans',sans-serif;font-size:13.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:7px;transition:all .2s}
        .btn-p:hover{opacity:.9;transform:translateY(-1px);box-shadow:0 6px 20px rgba(37,99,235,.35)}
        .btn-g{background:#f8fafc;border:1.5px solid #e2e8f0;color:#475569;padding:9px 18px;border-radius:9px;cursor:pointer;font-family:'DM Sans',sans-serif;font-size:13.5px;font-weight:600;display:inline-flex;align-items:center;gap:6px;transition:all .18s}
        .btn-g:hover{background:#f1f5f9;border-color:#cbd5e1}
        .btn-d{background:#fef2f2;border:1.5px solid #fecaca;color:#dc2626;padding:9px 18px;border-radius:9px;cursor:pointer;font-family:'DM Sans',sans-serif;font-size:13.5px;font-weight:600;display:inline-flex;align-items:center;gap:6px;transition:all .18s}
        .btn-d:hover{background:#fee2e2}
        .card{background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(0,0,0,.06),0 4px 14px rgba(0,0,0,.04)}
        .nav-btn{display:flex;align-items:center;gap:9px;padding:10px 14px;border-radius:10px;cursor:pointer;font-size:13px;font-weight:600;transition:all .18s;color:#64748b;border:none;background:none;width:100%;text-align:left}
        .nav-btn:hover{background:#eff6ff;color:#1e3a5f}
        .nav-btn.active{background:linear-gradient(135deg,#1e3a5f,#2563eb);color:#fff;box-shadow:0 4px 14px rgba(30,58,95,.3)}
        .chip-cls{padding:6px 13px;border-radius:8px;cursor:pointer;font-weight:700;font-size:12px;border:1.5px solid #e2e8f0;background:#fff;color:#64748b;transition:all .18s;white-space:nowrap;font-family:'DM Sans',sans-serif}
        .chip-cls.on{background:#1e3a5f;color:#fff;border-color:#1e3a5f;box-shadow:0 2px 8px rgba(30,58,95,.3)}
        .chip-sec{padding:7px 16px;border-radius:8px;cursor:pointer;font-weight:700;font-size:13px;border:1.5px solid #e2e8f0;background:#fff;color:#64748b;transition:all .18s;font-family:'DM Sans',sans-serif}
        .chip-sec.on{background:#1e3a5f;color:#fff;border-color:#1e3a5f}
        .att-btn{width:34px;height:34px;border-radius:8px;border:none;cursor:pointer;font-size:12px;font-weight:800;transition:all .15s;display:flex;align-items:center;justify-content:center;font-family:'DM Sans',sans-serif}
        .att-btn.P{background:#dcfce7;color:#166534}.att-btn.P.on{background:#16a34a;color:#fff;box-shadow:0 3px 8px rgba(22,163,74,.4)}
        .att-btn.A{background:#fee2e2;color:#991b1b}.att-btn.A.on{background:#dc2626;color:#fff;box-shadow:0 3px 8px rgba(220,38,38,.4)}
        .att-btn.L{background:#fef9c3;color:#854d0e}.att-btn.L.on{background:#ca8a04;color:#fff;box-shadow:0 3px 8px rgba(202,138,4,.4)}
        .tr:hover{background:#f8fafc}
        .card-hover{transition:transform .15s,box-shadow .15s;cursor:pointer}
        .card-hover:hover{transform:translateY(-2px);box-shadow:0 8px 28px rgba(0,0,0,.12)!important}
        .tab-pill{padding:7px 16px;border-radius:8px;cursor:pointer;font-weight:700;font-size:12.5px;border:none;background:none;color:#64748b;transition:all .18s;font-family:'DM Sans',sans-serif}
        .tab-pill.on{background:#1e3a5f;color:#fff}
        select option{font-family:'DM Sans',sans-serif}
        input[type=checkbox]{width:15px;height:15px;cursor:pointer}
      `}</style>

      {/* ── SIDEBAR ── */}
      <aside style={{width:220,flexShrink:0,background:"#fff",borderRight:"1px solid #e2e8f0",display:"flex",flexDirection:"column",padding:"18px 10px",position:"fixed",top:0,bottom:0,zIndex:100,overflowY:"auto"}}>
        <div style={{padding:"0 6px 18px",borderBottom:"1px solid #f1f5f9",marginBottom:10}}>
          <div style={{display:"flex",alignItems:"center",gap:9,marginBottom:8}}>
            <div style={{width:36,height:36,borderRadius:9,background:"linear-gradient(135deg,#1e3a5f,#2563eb)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:19,flexShrink:0}}>🏫</div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:12.5,fontWeight:700,color:"#0f172a",lineHeight:1.3}}>Guru Nanak Sr. Sec School</div>
          </div>
          <div style={{display:"flex",flexWrap:"wrap",gap:4}}>
            <Tag label="Sangoha, Karnal" color="#475569" bg="#f1f5f9"/>
            <Tag label="✦ ICSE" color="#b45309" bg="#fef3c7"/>
          </div>
        </div>
        <nav style={{flex:1,display:"flex",flexDirection:"column",gap:2}}>
          {NAV.map(n=>(
            <button key={n.id} className={`nav-btn${tab===n.id?" active":""}`} onClick={()=>setTab(n.id)}>
              <Icon n={n.icon} s={16}/>{n.label}
              {n.id==="students"&&<span style={{marginLeft:"auto",background:tab===n.id?"rgba(255,255,255,.25)":"#e0f2fe",color:tab===n.id?"#fff":"#0284c7",borderRadius:20,padding:"1px 7px",fontSize:11,fontWeight:800}}>{students.length}</span>}
            </button>
          ))}
        </nav>
        <div style={{borderTop:"1px solid #f1f5f9",paddingTop:12,paddingLeft:6,paddingRight:6}}>
          <div style={{fontSize:10.5,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".06em"}}>Logged in as</div>
          <div style={{fontSize:13,fontWeight:800,color:"#0f172a",marginTop:3,wordBreak:"break-word"}}>{userProfile?.username || currentUser.email}</div>
          <div style={{fontSize:11,color:"#64748b",fontWeight:700,marginTop:2}}>2026 – 2027 </div>
          <button onClick={handleLogout} className="btn-g" style={{width:"100%",justifyContent:"center",marginTop:10,padding:"7px 10px",fontSize:12}}>Logout</button>
        </div>
      </aside>

      {/* ── MAIN ── */}
      <main style={{marginLeft:220,flex:1,minHeight:"100vh"}}>
        {/* Topbar */}
        <div style={{background:"#fff",borderBottom:"1px solid #e2e8f0",padding:"13px 26px",display:"flex",alignItems:"center",justifyContent:"space-between",position:"sticky",top:0,zIndex:50}}>
          <div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:700,color:"#0f172a"}}>{NAV.find(n=>n.id===tab)?.label}</div>
            <div style={{fontSize:11,color:"#94a3b8",fontWeight:600,marginTop:1}}>Guru Nanak Sr. Sec School · ICSE Affiliated · Sangoha, Karnal · Est. {SCHOOL.estd}</div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div style={{textAlign:"right"}}>
              <div style={{fontSize:12,color:"#0f172a",fontWeight:800}}>👤 {userProfile?.username || "admin"}</div>
              <div style={{fontSize:11,color:"#94a3b8",fontWeight:700,textTransform:"capitalize"}}>{userProfile?.role || "admin"} · {today.toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric"})}</div>
            </div>
            <Avatar name={userProfile?.name || currentUser.email || "School Admin"} size={34}/>
          </div>
        </div>

        <div style={{padding:"22px 26px 48px"}}>
          {tab==="dashboard"   && <Dashboard {...PROPS} setTab={setTab}/>}
          {tab==="myprofile"   && ((canAccess[userRole] || []).includes("myprofile") ? <MyProfileTab {...PROPS}/> : <AccessDenied />)}
          {tab==="students"    && ((canAccess[userRole] || []).includes("students") ? <StudentsTab {...PROPS}/> : <AccessDenied />)}
          {tab==="teachers"    && ((canAccess[userRole] || []).includes("teachers") ? <TeachersTab {...PROPS}/> : <AccessDenied />)}
          {tab==="staff"       && ((canAccess[userRole] || []).includes("staff") ? <StaffTab {...PROPS}/> : <AccessDenied />)}
          {tab==="attendance"  && ((canAccess[userRole] || []).includes("attendance") ? <AttendanceTab {...PROPS}/> : <AccessDenied />)}
          {tab==="results"     && ((canAccess[userRole] || []).includes("results") ? <ExamResultsTab {...PROPS}/> : <AccessDenied />)}
          {tab==="reports"     && ((canAccess[userRole] || []).includes("reports") ? <ReportsTab {...PROPS}/> : <AccessDenied />)}
          {tab==="announcements"&&<AnnouncementsTab {...PROPS}/>}
          {tab==="admin"       && (isAdmin ? <AdminPanel {...PROPS} userProfile={userProfile} currentUser={currentUser}/> : <AccessDenied />)}
          {tab==="enterprise"  && (isAdmin ? <EnterpriseCenter {...PROPS}/> : <AccessDenied />)}
          {tab==="settings"    && <SettingsTab {...PROPS}/>}
        </div>
      </main>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════════════
   MY INFORMATION / SELF-SERVICE PROFILE
═══════════════════════════════════════════════════════════════ */

function StudentSelfProfileForm({ data, cfDefs = [], onSave }) {
  const buildFormState = (source = {}) => {
    const customFields = { ...(source?.customFields || {}) };
    (cfDefs || []).forEach((cf) => {
      const key = String(cf.id || cf.label || "");
      if (key && customFields[key] === undefined) customFields[key] = "";
    });
    return { ...(source || {}), customFields };
  };

  const [form, setForm] = useState(() => buildFormState(data || {}));

  useEffect(() => {
    setForm(buildFormState(data || {}));
  }, [data?.id, JSON.stringify(cfDefs || [])]);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const setCustom = (key, value) => setForm((prev) => ({ ...prev, customFields: { ...(prev.customFields || {}), [key]: value } }));

  return (
    <div>
      <div style={{padding:"18px 22px",display:"grid",gridTemplateColumns:"repeat(2,minmax(180px,1fr))",gap:12}}>
        <div style={{gridColumn:"1/-1",fontSize:11,fontWeight:900,color:"#1e3a5f",textTransform:"uppercase",letterSpacing:".07em",borderBottom:"2px solid #dbeafe",paddingBottom:7}}>Student Personal Information</div>
        <F.input label="Full Name *" full value={form.name || ""} onChange={(e)=>setField("name", e.target.value)} placeholder="Your full name" />
        <F.input label="Admission No." value={form.admNo || ""} onChange={(e)=>setField("admNo", e.target.value)} placeholder="GNSS/10/001" />
        <F.sel label="Class" value={form.cls || "1st"} onChange={(e)=>setField("cls", e.target.value)}>{CLASSES.map((c)=><option key={c}>{c}</option>)}</F.sel>
        <F.sel label="Section" value={form.sec || "A"} onChange={(e)=>setField("sec", e.target.value)}>{SECTIONS.map((x)=><option key={x}>{x}</option>)}</F.sel>
        <F.input label="Roll No." value={form.roll || ""} onChange={(e)=>setField("roll", e.target.value)} />
        <F.input label="Date of Birth" type="date" value={form.dob || ""} onChange={(e)=>setField("dob", e.target.value)} />
        <F.sel label="Gender" value={form.gender || "Male"} onChange={(e)=>setField("gender", e.target.value)}>{["Male","Female","Other"].map((x)=><option key={x}>{x}</option>)}</F.sel>
        <F.sel label="Blood Group" value={form.blood || "Unknown"} onChange={(e)=>setField("blood", e.target.value)}>{BLOOD_GROUPS.map((x)=><option key={x}>{x}</option>)}</F.sel>
        <F.input label="Aadhaar Number" value={form.aadhaar || ""} onChange={(e)=>setField("aadhaar", e.target.value)} placeholder="XXXX-XXXX-XXXX" />
        <F.input label="Phone" value={form.phone || ""} onChange={(e)=>setField("phone", e.target.value)} placeholder="9876XXXXXX" />
        <F.input label="Alternate / Parent Phone" value={form.altPhone || ""} onChange={(e)=>setField("altPhone", e.target.value)} placeholder="9876XXXXXX" />
        <F.input label="Father Name" value={form.fatherName || ""} onChange={(e)=>setField("fatherName", e.target.value)} />
        <F.input label="Mother Name" value={form.motherName || ""} onChange={(e)=>setField("motherName", e.target.value)} />
        <F.sel label="Category" value={form.category || "General"} onChange={(e)=>setField("category", e.target.value)}>{CATEGORIES.map((x)=><option key={x}>{x}</option>)}</F.sel>
        <F.input label="Religion" value={form.religion || ""} onChange={(e)=>setField("religion", e.target.value)} />
        <F.text label="Address" full value={form.address || ""} onChange={(e)=>setField("address", e.target.value)} />
        {(cfDefs || []).map((cf) => {
          const key = String(cf.id || cf.label || "");
          if (!key) return null;
          return (
            <F.input
              key={key}
              label={cf.label || key}
              value={(form.customFields || {})[key] || ""}
              onChange={(e)=>setCustom(key, e.target.value)}
              placeholder={cf.placeholder || ""}
            />
          );
        })}
        <div style={{gridColumn:"1/-1",background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:12,padding:12,fontSize:12,fontWeight:700,color:"#64748b",lineHeight:1.6}}>
          You can edit only your personal profile information. Attendance and exam results are locked and can be updated only by your allotted class teacher, principal, or admin.
        </div>
      </div>
      <div style={{padding:"14px 22px 22px",borderTop:"1px solid #f1f5f9",display:"flex",justifyContent:"flex-end"}}>
        <button className="btn-p" onClick={()=>onSave(form)}>Save My Information</button>
      </div>
    </div>
  );
}

function MyProfileTab({ userProfile, currentUser, students, teachers, staff, cfDefs, saveStudents, saveTeachers, saveStaff }) {
  const role = (userProfile?.role || "staff").toLowerCase();
  const uid = currentUser?.uid || userProfile?.uid || "";
  const email = (currentUser?.email || userProfile?.email || "").toLowerCase();
  const displayName = userProfile?.name || currentUser?.displayName || email || "";
  const [savedMsg, setSavedMsg] = useState("");

  const sameUser = (r = {}) => {
    const recordEmail = String(r.email || r.studentEmail || r.parentEmail || "").toLowerCase();
    return r.createdBy === uid || r.uid === uid || r.linkedUserUid === uid || (!!email && recordEmail === email);
  };

  const linkedStudent = findOwnStudentRecord(students, userProfile, currentUser);
  const ownTeacher = findOwnTeacherRecord(teachers, userProfile, currentUser) || teachers.find(sameUser);
  const ownStaff = findOwnStaffRecord(staff, userProfile, currentUser) || staff.find(sameUser);

  const saveOwnStudent = async (form) => {
    const id = linkedStudent?.id || uid || `student_${Date.now()}`;
    const record = {
      ...form,
      id,
      uid,
      userUid: uid,
      authUid: uid,
      linkedUserUid: uid,
      name: form.name || displayName,
      studentEmail: email,
      email,
      updatedBy: email,
      updatedAt: new Date().toISOString(),
    };
    const next = [...students.filter((s) => String(s.id) !== String(id)), record];
    await saveStudents(next);
    setSavedMsg("Student information saved ✅ You can edit only this linked student profile.");
  };

  const saveOwnTeacher = async (form) => {
    const id = form.id || ownTeacher?.id || `teacher_${uid || Date.now()}`;
    const record = {
      ...form,
      id,
      name: form.name || displayName,
      email: form.email || email,
      linkedUserUid: uid,
      uid,
      userUid: uid,
      authUid: uid,
      teacherEmail: email,
      updatedBy: email,
      updatedAt: new Date().toISOString(),
      createdBy: form.createdBy || uid,
      createdByEmail: form.createdByEmail || email,
    };
    const next = [...teachers.filter((t) => String(t.id) !== String(id)), record];
    await saveTeachers(next);
    setSavedMsg("Teacher information saved ✅ The global Teachers list will update automatically.");
  };

  const saveOwnStaff = async (form) => {
    const id = form.id || ownStaff?.id || `staff_${uid || Date.now()}`;
    const record = {
      ...form,
      id,
      name: form.name || displayName,
      email: form.email || email,
      linkedUserUid: uid,
      uid,
      userUid: uid,
      authUid: uid,
      staffEmail: email,
      updatedBy: email,
      updatedAt: new Date().toISOString(),
      createdBy: form.createdBy || uid,
      createdByEmail: form.createdByEmail || email,
    };
    const next = [...staff.filter((st) => String(st.id) !== String(id)), record];
    await saveStaff(next);
    setSavedMsg("Staff information saved ✅ The global Staff list will update automatically.");
  };

  const commonHeader = (
    <div className="card" style={{padding:18,border:"1px solid #e2e8f0"}}>
      <div style={{display:"flex",alignItems:"center",gap:12,justifyContent:"space-between",flexWrap:"wrap"}}>
        <div>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:21,fontWeight:800,color:"#0f172a"}}>👤 My Information</div>
          <div style={{fontSize:12,color:"#64748b",fontWeight:700,marginTop:3}}>Fill your own profile details. Admin can see it immediately in the main list.</div>
        </div>
        <div style={{background:"#eff6ff",border:"1px solid #bfdbfe",borderRadius:12,padding:"9px 12px",fontSize:12,fontWeight:900,color:"#1e3a5f",textTransform:"capitalize"}}>
          Role: {role}
        </div>
      </div>
      {savedMsg && <div style={{marginTop:12,background:"#ecfdf5",border:"1px solid #bbf7d0",color:"#065f46",borderRadius:10,padding:"9px 12px",fontSize:12,fontWeight:800}}>{savedMsg}</div>}
    </div>
  );

  if (role === "student") {
    const data = linkedStudent || {
      id: uid || `student_${Date.now()}`,
      uid,
      userUid: uid,
      authUid: uid,
      admNo: userProfile?.linkIdentifier || "",
      name: displayName,
      cls: "1st",
      sec: "A",
      roll: "",
      dob: userProfile?.dob || "",
      gender: "Male",
      blood: "Unknown",
      fatherName: "",
      motherName: "",
      phone: "",
      altPhone: "",
      address: "",
      admDate: todayStr,
      category: "General",
      religion: "",
      aadhaar: "",
      email,
      studentEmail: email,
      linkedUserUid: uid,
      createdBy: uid,
    };
    return <div style={{display:"flex",flexDirection:"column",gap:16}}>{commonHeader}<div className="card" style={{padding:0,overflow:"hidden"}}><MHead title="Student Profile" sub="Students can update personal details only. Attendance/results are locked." onClose={()=>{}}/><StudentSelfProfileForm data={data} cfDefs={cfDefs} onSave={saveOwnStudent}/></div></div>;
  }

  if (role === "teacher") {
    const data = ownTeacher || {
      id: `teacher_${uid || Date.now()}`,
      empNo: "",
      name: displayName,
      gender: "Male",
      dob: userProfile?.dob || "",
      phone: "",
      email,
      qualification: "",
      subjects: [],
      classInCharge: "",
      section: "A",
      designation: "Teacher",
      admDate: todayStr,
      address: "",
      experience: "",
      salary: "",
      linkedUserUid: uid,
    };
    return <div style={{display:"flex",flexDirection:"column",gap:16}}>{commonHeader}<div className="card" style={{padding:0,overflow:"hidden"}}><MHead title="Teacher Profile" sub="This creates/updates your Teacher record" onClose={()=>{}}/><TeacherForm data={data} mode="edit" onSave={saveOwnTeacher} onDelete={()=>{}} onClose={()=>{}} onEdit={()=>{}}/></div></div>;
  }

  if (role === "staff" || role === "admin" || role === "principal") {
    const data = ownStaff || {
      id: `staff_${uid || Date.now()}`,
      empNo: "",
      name: displayName,
      role: "Other",
      gender: "Male",
      dob: userProfile?.dob || "",
      phone: "",
      email,
      admDate: todayStr,
      address: "",
      qualification: "",
      salary: "",
      customFields: {},
      linkedUserUid: uid,
    };
    return <div style={{display:"flex",flexDirection:"column",gap:16}}>{commonHeader}<div className="card" style={{padding:0,overflow:"hidden"}}><MHead title="Staff Profile" sub="This creates/updates your Staff record" onClose={()=>{}}/><StaffForm data={data} mode="edit" cfDefs={cfDefs} onSave={saveOwnStaff} onDelete={()=>{}} onClose={()=>{}} onEdit={()=>{}}/></div></div>;
  }

  if (role === "parent") {
    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        {commonHeader}
        <div className="card" style={{padding:20,border:"1px solid #e2e8f0"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:800,color:"#0f172a",marginBottom:8}}>👨‍👩‍👧 Parent Profile</div>
          <div style={{fontSize:13,fontWeight:700,color:"#64748b",lineHeight:1.7}}>Parents can view linked child results. Ask admin to link your account with a child Student ID / Admission No. from Admin Panel.</div>
          {linkedStudent ? <div style={{marginTop:12,fontSize:13,fontWeight:800,color:"#065f46"}}>Linked child: {linkedStudent.name} ({linkedStudent.admNo || linkedStudent.id})</div> : <div style={{marginTop:12,fontSize:13,fontWeight:800,color:"#991b1b"}}>No linked student found yet.</div>}
        </div>
      </div>
    );
  }

  return <AccessDenied />;
}

/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE CENTER
═══════════════════════════════════════════════════════════════ */
function EnterpriseCenter({ students, teachers, staff, attendance, teacherAttendance, staffAttendance, examResults, announcements, userProfile, exportEnterpriseBackup, logAction }) {
  const totalPeople = students.length + teachers.length + staff.length;
  const dataHealth = [
    { label: "Student Records", value: students.length, target: 1, emoji: "🎓" },
    { label: "Teacher Records", value: teachers.length, target: 1, emoji: "👨‍🏫" },
    { label: "Staff Records", value: staff.length, target: 1, emoji: "🧑‍💼" },
    { label: "Exam Results", value: examResults.length, target: 1, emoji: "📝" },
    { label: "Announcements", value: announcements.length, target: 1, emoji: "🔔" },
  ];

  const attendanceDays = Object.keys(attendance || {}).length + Object.keys(teacherAttendance || {}).length + Object.keys(staffAttendance || {}).length;
  const readiness = Math.round(([
    students.length > 0,
    teachers.length > 0,
    staff.length > 0,
    userProfile?.role === "admin",
    Boolean(exportEnterpriseBackup),
    Boolean(logAction),
  ].filter(Boolean).length / 6) * 100);

  const copyRules = async () => {
    await copyTextToClipboard(FIRESTORE_RULES_TEMPLATE);
    await logAction?.("Firestore rules copied", { module: "EnterpriseCenter" });
    alert("Firestore security rules copied ✅");
  };

  const securityItems = [
    ["Default signup role", ENTERPRISE.defaultRole, "New users cannot self-select admin."],
    ["Admin-only Enterprise Center", "Enabled", "Only admins can open this page."],
    ["Audit logs", "Enabled", "Role changes, attendance, exports and key actions are logged."],
    ["Data backup", "Enabled", "Admin can export JSON backup anytime."],
    ["Recommended Firestore rules", "Available", "Copy and publish in Firebase Console."],
  ];

  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div className="card" style={{padding:24,background:"linear-gradient(135deg,#0f172a,#1e3a5f)",color:"#fff"}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:16,alignItems:"center",flexWrap:"wrap"}}>
          <div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:26,fontWeight:900}}>🏢 Enterprise Control Center</div>
            <div style={{fontSize:13,fontWeight:700,opacity:.9,marginTop:4}}>{SCHOOL.name} · {ENTERPRISE.academicYear} · {ENTERPRISE.version}</div>
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
            <button className="btn-g" onClick={copyRules}>🔐 Copy Security Rules</button>
            <button className="btn-p" onClick={exportEnterpriseBackup}>⬇️ Export Backup</button>
          </div>
        </div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:14}}>
        {[
          ["Readiness", `${readiness}%`, "🚀", "#eff6ff", "#1e40af"],
          ["Total People", totalPeople, "👥", "#ecfdf5", "#065f46"],
          ["Attendance Days", attendanceDays, "✅", "#fef3c7", "#92400e"],
          ["Result Entries", examResults.length, "📊", "#f5f3ff", "#5b21b6"],
        ].map(([label,value,emoji,bg,color]) => (
          <div key={label} className="card" style={{padding:20,background:bg,boxShadow:"none"}}>
            <div style={{fontSize:26}}>{emoji}</div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:34,fontWeight:900,color,lineHeight:1,marginTop:8}}>{value}</div>
            <div style={{fontSize:12,fontWeight:900,color:"#64748b",marginTop:5,textTransform:"uppercase",letterSpacing:".05em"}}>{label}</div>
          </div>
        ))}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <div className="card" style={{padding:20}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:900,color:"#0f172a",marginBottom:14}}>🛡️ Security & Governance</div>
          {securityItems.map(([title,status,desc]) => (
            <div key={title} style={{display:"grid",gridTemplateColumns:"1fr auto",gap:12,padding:"12px 0",borderBottom:"1px solid #f1f5f9"}}>
              <div>
                <div style={{fontSize:13,fontWeight:900,color:"#0f172a"}}>{title}</div>
                <div style={{fontSize:11,fontWeight:700,color:"#64748b",marginTop:2}}>{desc}</div>
              </div>
              <Tag label={status} color="#065f46" bg="#dcfce7" />
            </div>
          ))}
        </div>

        <div className="card" style={{padding:20}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:900,color:"#0f172a",marginBottom:14}}>📦 Module Health</div>
          {dataHealth.map((m) => {
            const ok = m.value >= m.target;
            return (
              <div key={m.label} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 0",borderBottom:"1px solid #f1f5f9"}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <span style={{fontSize:22}}>{m.emoji}</span>
                  <div>
                    <div style={{fontSize:13,fontWeight:900,color:"#0f172a"}}>{m.label}</div>
                    <div style={{fontSize:11,fontWeight:700,color:"#94a3b8"}}>Records: {m.value}</div>
                  </div>
                </div>
                <Tag label={ok ? "Healthy" : "Needs data"} color={ok ? "#065f46" : "#92400e"} bg={ok ? "#dcfce7" : "#fef3c7"}/>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card" style={{padding:20}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:900,color:"#0f172a",marginBottom:10}}>✅ Production Checklist</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:10}}>
          {[
            "Publish strict Firestore rules copied above",
            "Enable Firebase Authentication email templates",
            "Create at least two admin accounts",
            "Schedule weekly JSON backup export",
            "Test staff, teacher, parent and student access",
            "Deploy production build with Vercel/Firebase Hosting",
          ].map((item) => <div key={item} style={{padding:12,border:"1px solid #e2e8f0",borderRadius:12,fontSize:12,fontWeight:800,color:"#475569",background:"#f8fafc"}}>✓ {item}</div>)}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ADMIN PANEL
═══════════════════════════════════════════════════════════════ */
function AccessDenied() {
  return (
    <div className="card" style={{padding:24,border:"1px solid #fecaca",background:"#fff7f7"}}>
      <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:800,color:"#991b1b"}}>🔐 Access denied</div>
      <div style={{fontSize:13,fontWeight:700,color:"#7f1d1d",marginTop:6}}>Only admin users can open the Admin Panel.</div>
    </div>
  );
}

function AdminPanel({ students, teachers, staff, announcements, userProfile, currentUser }) {
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [busyUserId, setBusyUserId] = useState("");

  useEffect(() => {
    const usersRef = collection(db, COLLECTIONS.users);
    const unsub = onSnapshot(usersRef, (snapshot) => {
      const list = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
      list.sort((a, b) => (a.name || a.email || "").localeCompare(b.name || b.email || ""));
      setUsers(list);
    }, (error) => {
      console.error("Users realtime load failed:", error);
    });

    return unsub;
  }, []);

  useEffect(() => {
    const logsQuery = query(
      collection(db, COLLECTIONS.auditLogs),
      orderBy("createdAt", "desc"),
      limit(12)
    );

    const unsub = onSnapshot(logsQuery, (snapshot) => {
      setAuditLogs(snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
    }, (error) => {
      console.error("Audit logs realtime load failed:", error);
    });

    return unsub;
  }, []);

  const updateUserRole = async (targetUser, newRole) => {
    if (!targetUser?.uid && !targetUser?.id) return;

    const targetUid = targetUser.uid || targetUser.id;
    const oldRole = targetUser.role || "staff";

    if (oldRole === newRole) return;

    if (targetUid === currentUser?.uid && newRole !== "admin") {
      alert("You cannot remove your own admin access while logged in.");
      return;
    }

    try {
      setBusyUserId(targetUid);
      await updateDoc(doc(db, COLLECTIONS.users, targetUid), {
        role: newRole,
        updatedAt: new Date().toISOString(),
      });

      await setDoc(doc(collection(db, COLLECTIONS.auditLogs)), {
        action: "ROLE_CHANGED",
        targetUid,
        targetName: targetUser.name || "Unknown user",
        targetEmail: targetUser.email || "",
        oldRole,
        newRole,
        changedByUid: currentUser?.uid || "",
        changedByName: userProfile?.name || currentUser?.email || "Admin",
        changedByEmail: currentUser?.email || "",
        createdAt: serverTimestamp(),
        createdAtText: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Role update failed:", error);
      alert("Role update failed: " + error.message);
    } finally {
      setBusyUserId("");
    }
  };

  const roleCounts = users.reduce((acc, u) => {
    const role = (u.role || "staff").toLowerCase();
    acc[role] = (acc[role] || 0) + 1;
    return acc;
  }, {});

  const cards = [
    { label: "Total Students", value: students.length, emoji: "🎓", bg: "#eff6ff", color: "#1e40af" },
    { label: "Teachers", value: teachers.length, emoji: "👨‍🏫", bg: "#ecfdf5", color: "#065f46" },
    { label: "Staff Records", value: staff.length, emoji: "🧑‍💼", bg: "#fef3c7", color: "#92400e" },
    { label: "App Users", value: users.length, emoji: "👥", bg: "#f5f3ff", color: "#5b21b6" },
  ];

  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div className="card" style={{padding:22,background:"linear-gradient(135deg,#1e3a5f,#2563eb)",color:"#fff"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:24,fontWeight:800}}>📊 Admin Control Panel</div>
        <div style={{fontSize:13,fontWeight:700,opacity:.9,marginTop:4}}>Signed in as {userProfile?.username || "admin"} · Role: {userProfile?.role || "admin"}</div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:14}}>
        {cards.map((c) => (
          <div key={c.label} className="card" style={{padding:20,background:c.bg,boxShadow:"none"}}>
            <div style={{fontSize:26}}>{c.emoji}</div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:34,fontWeight:800,color:c.color,lineHeight:1,marginTop:8}}>{c.value}</div>
            <div style={{fontSize:12,fontWeight:800,color:"#64748b",marginTop:5,textTransform:"uppercase",letterSpacing:".05em"}}>{c.label}</div>
          </div>
        ))}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1.15fr .85fr",gap:16}}>
        <div className="card" style={{padding:20}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:800,color:"#0f172a",marginBottom:12}}>👥 User Role Management</div>
          <div style={{fontSize:12,color:"#64748b",fontWeight:700,marginBottom:14}}>New signups are created as staff. Admins can promote users here. Changes update live without refresh.</div>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {users.map((u) => {
              const uid = u.uid || u.id;
              const isSelf = uid === currentUser?.uid;
              return (
                <div key={uid} style={{display:"grid",gridTemplateColumns:"1.4fr .65fr",gap:10,alignItems:"center",padding:"11px 12px",border:"1px solid #e2e8f0",borderRadius:12,background:"#f8fafc"}}>
                  <div style={{minWidth:0}}>
                    <div style={{fontSize:13,fontWeight:800,color:"#0f172a",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{u.name || "Unnamed User"} {isSelf ? "(You)" : ""}</div>
                    <div style={{fontSize:11,fontWeight:700,color:"#64748b",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{u.email}</div>
                    <div style={{fontSize:11,fontWeight:800,color:"#2563eb",marginTop:2}}>{u.username || "No username"}</div>
                  </div>
                  <select
                    value={(u.role || "staff").toLowerCase()}
                    disabled={busyUserId === uid}
                    onChange={(e) => updateUserRole(u, e.target.value)}
                    style={{padding:"9px 10px",border:"1.5px solid #cbd5e1",borderRadius:9,fontWeight:800,textTransform:"capitalize",background:"#fff",cursor:"pointer"}}
                  >
                    <option value="staff">Staff</option>
                    <option value="teacher">Teacher</option>
                    <option value="student">Student</option>
                    <option value="parent">Parent</option>
                    <option value="admin">Admin</option>
                    <option value="principal">Principal</option>
                  </select>
                </div>
              );
            })}
            {users.length === 0 && <div style={{fontSize:13,fontWeight:700,color:"#94a3b8"}}>No users found yet.</div>}
          </div>
        </div>

        <div className="card" style={{padding:20}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:800,color:"#0f172a",marginBottom:12}}>📈 User Analytics</div>
          {[
            ["Admins", roleCounts.admin || 0, "#dbeafe", "#1e40af"],
            ["Teachers", roleCounts.teacher || 0, "#dcfce7", "#166534"],
            ["Staff Users", roleCounts.staff || 0, "#fef3c7", "#92400e"],
            ["Students", roleCounts.student || 0, "#e0f2fe", "#0369a1"],
            ["Parents", roleCounts.parent || 0, "#fce7f3", "#be185d"],
          ].map(([label, value, bg, color]) => (
            <div key={label} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 0",borderBottom:"1px solid #f1f5f9"}}>
              <div style={{fontSize:13,fontWeight:800,color:"#475569"}}>{label}</div>
              <span style={{background:bg,color,padding:"4px 10px",borderRadius:999,fontSize:12,fontWeight:900}}>{value}</span>
            </div>
          ))}
          <div style={{fontSize:12,lineHeight:1.7,color:"#64748b",fontWeight:700,marginTop:14}}>Use this panel to monitor system users and role distribution. Role changes are logged below for accountability.</div>
        </div>
      </div>

      <div className="card" style={{padding:20}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:800,color:"#0f172a",marginBottom:12}}>🧾 Audit Logs</div>
        <div style={{display:"flex",flexDirection:"column",gap:9}}>
          {auditLogs.map((log) => (
            <div key={log.id} style={{padding:"10px 12px",border:"1px solid #e2e8f0",borderRadius:12,background:"#f8fafc"}}>
              <div style={{fontSize:13,fontWeight:800,color:"#0f172a"}}>{log.changedByName || "Admin"} changed {log.targetName || log.targetEmail || "a user"}</div>
              <div style={{fontSize:11,fontWeight:700,color:"#64748b",marginTop:3}}>Role: {log.oldRole || "unknown"} → {log.newRole || "unknown"} · {log.createdAtText ? new Date(log.createdAtText).toLocaleString("en-IN") : "just now"}</div>
            </div>
          ))}
          {auditLogs.length === 0 && <div style={{fontSize:13,fontWeight:700,color:"#94a3b8"}}>No role-change logs yet.</div>}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   DASHBOARD
═══════════════════════════════════════════════════════════════ */
function Dashboard({students,teachers,staff,attendance,announcements,setTab}) {
  const todayAtt = attendance[todayStr]||{};
  const present  = Object.values(todayAtt).filter(v=>v==="P").length;
  const absent   = Object.values(todayAtt).filter(v=>v==="A").length;
  const onLeave  = Object.values(todayAtt).filter(v=>v==="L").length;

  const classCounts = CLASSES.map(c=>({cls:c,n:students.filter(s=>s.cls===c).length})).filter(x=>x.n>0);
  const weekPcts = WEEK_DATES.map(d=>{
    const a=attendance[d]||{};
    const p=Object.values(a).filter(v=>v==="P").length;
    return students.length ? Math.round(p/students.length*100) : 0;
  });
  const lowAtt = students.filter(s=>{
    const days=WEEK_DATES.filter(d=>attendance[d]);
    const p=days.filter(d=>attendance[d][s.id]==="P").length;
    return days.length&&(p/days.length*100)<75;
  });
  const classTeacherMap = {};
  teachers.forEach(t=>{ if(t.classInCharge) classTeacherMap[`${t.classInCharge}-${t.section||"A"}`]=t.name; });

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      {/* KPIs */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:14}}>
        {[
          {label:"Total Profiles",val:students.length+teachers.length+staff.length,emoji:"👥",color:"#1e3a5f",bg:"#eef2ff"},
          {label:"Total Students",val:students.length,emoji:"🎓",color:"#1e40af",bg:"#eff6ff"},
          {label:"Teachers",val:teachers.length,emoji:"👨‍🏫",color:"#065f46",bg:"#ecfdf5"},
          {label:"Staff",val:staff.length,emoji:"🏢",color:"#6b21a8",bg:"#f3e8ff"},
          {label:"Present Today",val:present,emoji:"✅",color:"#166534",bg:"#f0fdf4"},
          {label:"Absent Today",val:absent,emoji:"❌",color:"#991b1b",bg:"#fef2f2"},
        ].map(k=>(
          <div key={k.label} className="card" style={{padding:"18px 20px",background:k.bg,border:"none",boxShadow:"none"}}>
            <div style={{fontSize:24}}>{k.emoji}</div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:32,fontWeight:800,color:k.color,lineHeight:1,marginTop:8}}>{k.val}</div>
            <div style={{fontSize:12,fontWeight:700,color:"#64748b",marginTop:4}}>{k.label}</div>
          </div>
        ))}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1.5fr 1fr",gap:16}}>
        {/* Class enrollment */}
        <div className="card" style={{padding:"18px 20px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#0f172a",marginBottom:14}}>Class-wise Enrollment</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"6px 16px"}}>
            {classCounts.map(({cls,n})=>(
              <div key={cls} style={{display:"flex",alignItems:"center",gap:10,padding:"5px 0",borderBottom:"1px solid #f8fafc"}}>
                <div style={{fontWeight:800,fontSize:12,color:"#1e3a5f",width:60}}>Class {cls}</div>
                <div style={{flex:1,background:"#f1f5f9",borderRadius:99,height:6}}>
                  <div style={{width:`${Math.min(n/8*100,100)}%`,height:6,borderRadius:99,background:"linear-gradient(90deg,#1e3a5f,#2563eb)",transition:"width .6s"}}/>
                </div>
                <div style={{fontSize:12,fontWeight:800,color:"#475569",width:18,textAlign:"right"}}>{n}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Pinned notices */}
        <div className="card" style={{padding:"18px 20px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#0f172a",marginBottom:12}}>📌 Pinned Notices</div>
          {announcements.filter(a=>a.pinned).slice(0,4).map(a=>(
            <div key={a.id} style={{background:"#f8fafc",borderRadius:10,padding:"10px 12px",marginBottom:8,borderLeft:"3px solid #2563eb"}}>
              <div style={{fontWeight:800,fontSize:13,color:"#0f172a"}}>{a.title}</div>
              <div style={{fontSize:11,color:"#64748b",fontWeight:600,marginTop:3}}>📅 {new Date(a.date).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})} · <Tag label={a.type} color="#1e3a5f" bg="#dbeafe"/></div>
            </div>
          ))}
          {!announcements.some(a=>a.pinned)&&<div style={{fontSize:13,color:"#94a3b8",fontWeight:600}}>No pinned notices</div>}
        </div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1.5fr 1fr",gap:16}}>
        {/* Weekly trend */}
        <div className="card" style={{padding:"18px 20px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#0f172a",marginBottom:16}}>Weekly Attendance Trend</div>
          <div style={{display:"flex",alignItems:"flex-end",gap:8,height:96}}>
            {WEEK_DATES.map((d,i)=>{
              const p=weekPcts[i];
              const col = p>=75?"linear-gradient(180deg,#34d399,#059669)":p>=50?"linear-gradient(180deg,#fcd34d,#d97706)":"linear-gradient(180deg,#fc8181,#dc2626)";
              return (
                <div key={d} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:5}}>
                  <span style={{fontSize:10,fontWeight:800,color:"#64748b"}}>{p}%</span>
                  <div style={{width:"100%",borderRadius:"5px 5px 0 0",background:col,height:`${Math.max(p,4)}%`,transition:"height .6s ease"}}/>
                  <span style={{fontSize:10,fontWeight:700,color:"#94a3b8"}}>{"SMTWTFS"[i]}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Low attendance */}
        <div className="card" style={{padding:"18px 20px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#0f172a",marginBottom:12,display:"flex",alignItems:"center",gap:7}}>
            <span style={{color:"#ef4444"}}><Icon n="warn" s={15}/></span> Low Attendance (&lt;75%)
          </div>
          {lowAtt.length===0
            ? <div style={{fontSize:13,color:"#16a34a",fontWeight:700}}>🎉 All students above 75%!</div>
            : lowAtt.slice(0,5).map(s=>{
                const days=WEEK_DATES.filter(d=>attendance[d]);
                const p=days.length?Math.round(days.filter(d=>attendance[d][s.id]==="P").length/days.length*100):0;
                return (
                  <div key={s.id} style={{display:"flex",alignItems:"center",gap:8,padding:"7px 0",borderBottom:"1px solid #f8fafc"}}>
                    <Avatar name={s.name} size={30}/>
                    <div style={{flex:1}}>
                      <div style={{fontWeight:700,fontSize:13}}>{s.name}</div>
                      <div style={{fontSize:11,color:"#94a3b8",fontWeight:600}}>Class {s.cls}-{s.sec}</div>
                    </div>
                    <Tag label={`${p}%`} color="#991b1b" bg="#fee2e2"/>
                  </div>
                );
              })}
        </div>
      </div>

      {/* Class teachers quick ref */}
      <div className="card" style={{padding:"18px 20px"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#0f172a",marginBottom:14}}>Class Teachers (Incharge)</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(200px,1fr))",gap:10}}>
          {teachers.filter(t=>t.classInCharge).map(t=>(
            <div key={t.id} style={{background:"#f8fafc",borderRadius:10,padding:"10px 14px",display:"flex",alignItems:"center",gap:10}}>
              <Avatar name={t.name} size={34}/>
              <div>
                <div style={{fontWeight:700,fontSize:12.5,color:"#0f172a"}}>{t.name}</div>
                <div style={{fontSize:11,color:"#64748b",fontWeight:600}}>Class {t.classInCharge}-{t.section||"A"}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   STUDENTS
═══════════════════════════════════════════════════════════════ */
function StudentsTab({students,teachers,saveStudents,attendance,cfDefs,userProfile,currentUser}) {
  const [cls,setCls]   = useState("All");
  const [sec,setSec]   = useState("All");
  const [q,setQ]       = useState("");
  const [modal,setModal] = useState(null); // null | {mode:"add"|"view"|"edit", data?}
  const [viewTab,setViewTab] = useState("info");

  const role = String(userProfile?.role || "staff").toLowerCase();
  const elevated = roleIsElevated(role);
  const isTeacher = role === "teacher";
  const linkedStudent = findOwnStudentRecord(students, userProfile, currentUser);
  const visibleStudents = role === "student" ? (linkedStudent ? [linkedStudent] : []) : isTeacher ? students.filter((s) => teacherCanManageStudentRecord(s, teachers, userProfile, currentUser)) : students;

  const filtered = useMemo(()=>visibleStudents.filter(s=>
    (cls==="All"||s.cls===cls)&&
    (sec==="All"||s.sec===sec)&&
    (!q||String((s.name||"")+(s.admNo||"")+(s.fatherName||"")+(s.phone||"")).toLowerCase().includes(q.toLowerCase()))
  ),[visibleStudents,cls,sec,q]);

  const getPct = (sid) => {
    const days=WEEK_DATES.filter(d=>attendance[d]);
    const p=days.filter(d=>attendance[d]?.[sid]==="P").length;
    return days.length?Math.round(p/days.length*100):0;
  };

  const handleSave = async (data) => {
    if (role === "student") {
      alert("Students can edit only My Information, not the global Students list.");
      return;
    }
    if (isTeacher && !teacherCanManageStudentRecord(data, teachers, userProfile, currentUser)) {
      alert("Teachers can edit only students from their allotted class/section.");
      return;
    }
    let next;
    if(modal.mode==="add") next=[...students,{...data,id:"s"+Date.now(),createdBy:currentUser?.uid,createdByEmail:currentUser?.email,createdAt:new Date().toISOString()}];
    else next=students.map(s=>s.id===data.id?{...data,updatedBy:currentUser?.email,updatedAt:new Date().toISOString()}:s);
    await saveStudents(next);
    setModal(null);
  };
  const handleDelete = async (id) => {
    if(!window.confirm("Delete this student record? This cannot be undone.")) return;
    await saveStudents(students.filter(s=>s.id!==id));
    setModal(null);
  };

  const BLANK = {admNo:"",name:"",cls:"1st",sec:"A",roll:"",dob:"",gender:"Male",blood:"B+",fatherName:"",motherName:"",phone:"",altPhone:"",address:"",admDate:todayStr,category:"General",religion:"",aadhaar:""};

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      {/* Filters bar */}
      <div className="card" style={{padding:"14px 18px"}}>
        <div style={{display:"flex",flexWrap:"wrap",gap:14,alignItems:"center"}}>
          <div>
            <div style={{fontSize:10.5,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".05em",marginBottom:7}}>Class</div>
            <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
              <button className={`chip-cls${cls==="All"?" on":""}`} onClick={()=>setCls("All")}>All ({students.length})</button>
              {CLASSES.map(c=>{const n=students.filter(s=>s.cls===c).length;return n>0&&<button key={c} className={`chip-cls${cls===c?" on":""}`} onClick={()=>setCls(c)}>Class {c} <span style={{opacity:.7}}>({n})</span></button>;})}
            </div>
          </div>
          <div>
            <div style={{fontSize:10.5,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".05em",marginBottom:7}}>Section</div>
            <div style={{display:"flex",gap:5}}>
              <button className={`chip-sec${sec==="All"?" on":""}`} onClick={()=>setSec("All")}>All</button>
              {SECTIONS.map(s=><button key={s} className={`chip-sec${sec===s?" on":""}`} onClick={()=>setSec(s)}>Sec {s}</button>)}
            </div>
          </div>
          <div style={{flex:1,minWidth:200}}>
            <div style={{fontSize:10.5,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".05em",marginBottom:7}}>Search</div>
            <div style={{position:"relative"}}>
              <span style={{position:"absolute",left:10,top:"50%",transform:"translateY(-50%)",color:"#94a3b8"}}><Icon n="search" s={15}/></span>
              <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Name, Adm No, Father, Phone…" className="f-inp" style={{paddingLeft:34,width:"100%",padding:"8px 12px 8px 32px",border:"1.5px solid #e2e8f0",borderRadius:8,fontSize:13,background:"#f8fafc",outline:"none"}}/>
            </div>
          </div>
          <div style={{paddingTop:18}}>
            <button className="btn-p" onClick={()=>setModal({mode:"add",data:{...BLANK}})}><Icon n="plus" s={15}/>Enroll Student</button>
          </div>
        </div>
      </div>

      <div style={{fontSize:12,fontWeight:700,color:"#94a3b8"}}>Showing {filtered.length} of {students.length} students</div>

      {/* Student cards */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:13}}>
        {filtered.map(s=>{
          const pct=getPct(s.id);
          const col=pct>=75?"#16a34a":pct>=50?"#d97706":"#dc2626";
          return (
            <div key={s.id} className="card card-hover" style={{padding:16,border:"1.5px solid #e2e8f0"}} onClick={()=>{setModal({mode:"view",data:{...s}});setViewTab("info");}}>
              <div style={{display:"flex",alignItems:"center",gap:11,marginBottom:10}}>
                <Avatar name={s.name} size={42}/>
                <div style={{flex:1}}>
                  <div style={{fontWeight:800,fontSize:14,color:"#0f172a"}}>{s.name}</div>
                  <div style={{fontSize:11,color:"#64748b",fontWeight:600}}>{s.admNo}</div>
                  <div style={{display:"flex",gap:5,marginTop:4,flexWrap:"wrap"}}>
                    <Tag label={`Class ${s.cls}-${s.sec}`} color="#1e3a5f" bg="#dbeafe"/>
                    <Tag label={`Roll ${s.roll}`} color="#374151" bg="#f3f4f6"/>
                    <Tag label={s.category} color="#6b21a8" bg="#f3e8ff"/>
                  </div>
                </div>
                <div style={{position:"relative",width:44,height:44,flexShrink:0}}>
                  <Ring pct={pct} size={44} sw={4}/>
                  <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",fontSize:9.5,fontWeight:800,color:col}}>{pct}%</div>
                </div>
              </div>
              <div style={{borderTop:"1px solid #f1f5f9",paddingTop:9,display:"flex",flexDirection:"column",gap:2}}>
                <div style={{fontSize:12,color:"#475569"}}><b>Father:</b> {s.fatherName}</div>
                <div style={{fontSize:12,color:"#475569"}}><b>Mother:</b> {s.motherName||"—"}</div>
                <div style={{fontSize:12,color:"#475569"}}>📞 {s.phone}</div>
              {s.createdByEmail&&<div style={{fontSize:11,color:"#94a3b8",fontWeight:700}}>Created by: {s.createdByName || s.createdByEmail}</div>}
              </div>
            </div>
          );
        })}
        {filtered.length===0&&<div className="card" style={{gridColumn:"1/-1",textAlign:"center",padding:48,color:"#94a3b8",fontSize:14}}>No students found. Try adjusting filters or enroll a new student.</div>}
      </div>

      {/* Student Modal */}
      {modal&&(
        <Modal onClose={()=>setModal(null)} wide>
          <MHead title={modal.mode==="add"?"Enroll New Student":modal.data.name} sub={modal.mode!=="add"?`${modal.data.admNo} · Class ${modal.data.cls}-${modal.data.sec} · Roll ${modal.data.roll}`:null} onClose={()=>setModal(null)}/>
          {modal.mode!=="add"&&(
            <div style={{display:"flex",gap:6,padding:"12px 26px 0",borderBottom:"1px solid #f1f5f9"}}>
              {["info","family","admission"].map(t=><button key={t} className={`tab-pill${viewTab===t?" on":""}`} onClick={()=>setViewTab(t)}>{t==="info"?"Personal Info":t==="family"?"Family Details":"Admission"}</button>)}
            </div>
          )}
          <StudentForm data={modal.data} mode={modal.mode} viewTab={viewTab} onSave={handleSave} onDelete={handleDelete} onClose={()=>setModal(null)} onEdit={()=>setModal(p=>({...p,mode:"edit"}))}/>
        </Modal>
      )}
    </div>
  );
}

function StudentForm({ data, mode, viewTab, onSave, onDelete, onClose, onEdit }) {
  const [form, setForm] = useState(() => ({ ...data }));
  const editing = mode === "add" || mode === "edit";

  useEffect(() => {
    setForm({ ...data });
  }, [data?.id, mode]);

  const s = (k, v) => {
    setForm((prev) => ({
      ...prev,
      [k]: v,
    }));
  };

  const renderField = ({ label, k, type = "text", placeholder = "", full, opts }) => {
    if (!editing) {
      return (
        <F.wrap label={label} full={full}>
          <div style={{ fontSize: 14, fontWeight: 600, color: form[k] ? "#0f172a" : "#cbd5e1", padding: "4px 0" }}>
            {form[k] || "—"}
          </div>
        </F.wrap>
      );
    }

    if (opts) {
      return (
        <F.sel label={label} full={full} value={form[k] || ""} onChange={(e) => s(k, e.target.value)}>
          {opts.map((o) => <option key={o}>{o}</option>)}
        </F.sel>
      );
    }

    return (
      <F.input
        label={label}
        full={full}
        type={type}
        placeholder={placeholder}
        value={form[k] || ""}
        onChange={(e) => s(k, e.target.value)}
      />
    );
  };

  const show = (t) => mode === "add" || viewTab === t;

  return (
    <>
      <div style={{ padding: "20px 26px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        {(show("info") || mode === "add") && <>
          <div style={{ gridColumn: "1/-1", fontSize: 11, fontWeight: 800, color: "#1e3a5f", textTransform: "uppercase", letterSpacing: ".07em", borderBottom: "2px solid #dbeafe", paddingBottom: 6 }}>🎓 Personal Information</div>
          {renderField({ label: "Full Name *", k: "name", placeholder: "e.g. Aarav Singh", full: true })}
          {renderField({ label: "Admission No.", k: "admNo", placeholder: "e.g. GNSS/1/009" })}
          {renderField({ label: "Roll Number", k: "roll", placeholder: "01" })}
          {renderField({ label: "Class *", k: "cls", opts: CLASSES })}
          {renderField({ label: "Section *", k: "sec", opts: SECTIONS })}
          {renderField({ label: "Date of Birth", k: "dob", type: "date" })}
          {renderField({ label: "Gender", k: "gender", opts: ["Male", "Female", "Other"] })}
          {renderField({ label: "Blood Group", k: "blood", opts: BLOOD_GROUPS })}
          {renderField({ label: "Category", k: "category", opts: CATEGORIES })}
          {renderField({ label: "Religion", k: "religion", placeholder: "e.g. Sikh, Hindu" })}
          {renderField({ label: "Aadhaar Number", k: "aadhaar", placeholder: "XXXX-XXXX-XXXX" })}
        </>}

        {(show("family") || mode === "add") && <>
          <div style={{ gridColumn: "1/-1", fontSize: 11, fontWeight: 800, color: "#1e3a5f", textTransform: "uppercase", letterSpacing: ".07em", borderBottom: "2px solid #dbeafe", paddingBottom: 6, marginTop: mode === "add" ? 8 : 0 }}>👨‍👩‍👧 Family & Contact</div>
          {renderField({ label: "Father's Name *", k: "fatherName", placeholder: "e.g. Rajesh Singh" })}
          {renderField({ label: "Mother's Name", k: "motherName", placeholder: "e.g. Sunita Singh" })}
          {renderField({ label: "Primary Phone *", k: "phone", type: "tel", placeholder: "9876XXXXXX" })}
          {renderField({ label: "Alternate Phone", k: "altPhone", type: "tel", placeholder: "9876XXXXXX" })}
          {editing
            ? <F.text label="Home Address" full value={form.address || ""} onChange={(e) => s("address", e.target.value)} placeholder="House No., Gali, Village, Karnal" />
            : <F.wrap label="Home Address" full><div style={{ fontSize: 14, fontWeight: 600, color: form.address ? "#0f172a" : "#cbd5e1" }}>{form.address || "—"}</div></F.wrap>}
        </>}

        {(show("admission") || mode === "add") && <>
          <div style={{ gridColumn: "1/-1", fontSize: 11, fontWeight: 800, color: "#1e3a5f", textTransform: "uppercase", letterSpacing: ".07em", borderBottom: "2px solid #dbeafe", paddingBottom: 6, marginTop: mode === "add" ? 8 : 0 }}>📋 Admission Details</div>
          {renderField({ label: "Admission Date", k: "admDate", type: "date" })}
        </>}
        {!editing && <ProfileMetaBlock record={form} />}
      </div>

      {editing
        ? <MFoot onClose={onClose} onSave={() => { if (!form.name || !form.cls) { alert("Name and Class are required."); return; } onSave(form); }} saveLabel={mode === "add" ? "Enroll Student" : "Save Changes"}
            danger={mode === "edit"} onDanger={() => onDelete(form.id)} dangerLabel="Delete Student" />
        : <div style={{ padding: "14px 26px 22px", display: "flex", gap: 10, borderTop: "1px solid #f1f5f9" }}>
            <button className="btn-p" onClick={onEdit}><Icon n="edit" s={14} />Edit Record</button>
            <button className="btn-d" onClick={() => onDelete(form.id)}><Icon n="trash" s={14} />Delete</button>
            <button className="btn-g" onClick={onClose}>Close</button>
          </div>}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════
   TEACHERS
═══════════════════════════════════════════════════════════════ */
function TeachersTab({teachers,saveTeachers,students,userProfile,currentUser}) {
  const [q,setQ] = useState("");
  const [modal,setModal] = useState(null);
  const BLANK = {empNo:"",name:"",gender:"Male",dob:"",phone:"",email:"",qualification:"",subjects:[],classInCharge:"",section:"A",designation:"Teacher",admDate:todayStr,address:"",experience:"",salary:""};
  const role = String(userProfile?.role || "staff").toLowerCase();
  const elevated = roleIsElevated(role);
  const ownTeacher = findOwnTeacherRecord(teachers, userProfile, currentUser);
  const visibleTeachers = role === "teacher" ? (ownTeacher ? [ownTeacher] : []) : teachers;

  const filtered = visibleTeachers.filter(t=>(!q||String((t.name||"")+(t.empNo||"")+(t.phone||"")+(t.subjects||[]).join("")).toLowerCase().includes(q.toLowerCase())));

  const handleSave = async (data) => {
    if (!elevated && !(ownTeacher && String(data.id) === String(ownTeacher.id))) {
      alert("Teachers can edit only their own profile here. Principal/Admin can edit all teacher records.");
      return;
    }
    let next;
    if(modal.mode==="add") next=[...teachers,{...data,id:"t"+Date.now(),createdBy:currentUser?.uid,createdByEmail:currentUser?.email,createdAt:new Date().toISOString()}];
    else next=teachers.map(t=>t.id===data.id?{...data,updatedBy:currentUser?.email,updatedAt:new Date().toISOString()}:t);
    await saveTeachers(next);
    setModal(null);
  };
  const handleDelete = async (id) => {
    if(!elevated) return alert("Only principal/admin can delete teacher records.");
    if(!window.confirm("Delete this teacher record?")) return;
    await saveTeachers(teachers.filter(t=>t.id!==id));
    setModal(null);
  };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",gap:12,alignItems:"center"}}>
        <div style={{position:"relative",flex:1,maxWidth:360}}>
          <span style={{position:"absolute",left:10,top:"50%",transform:"translateY(-50%)",color:"#94a3b8"}}><Icon n="search" s={15}/></span>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search teachers…" className="f-inp" style={{paddingLeft:34,width:"100%",padding:"9px 12px 9px 34px",border:"1.5px solid #e2e8f0",borderRadius:8,fontSize:13,background:"#f8fafc",outline:"none"}}/>
        </div>
        {elevated && <button className="btn-p" onClick={()=>setModal({mode:"add",data:{...BLANK}})}><Icon n="plus" s={15}/>Add Teacher</button>}
      </div>

      {/* Class-in-charge quick view */}
      <div className="card" style={{padding:"16px 18px"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,color:"#0f172a",marginBottom:12}}>Class Incharge Assignment</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
          {CLASSES.map(c=>{
            const tc=teachers.find(t=>t.classInCharge===c);
            return (
              <div key={c} style={{background:tc?"#eff6ff":"#f8fafc",border:`1.5px solid ${tc?"#93c5fd":"#e2e8f0"}`,borderRadius:10,padding:"8px 13px",minWidth:130}}>
                <div style={{fontSize:10.5,fontWeight:800,color:"#64748b",textTransform:"uppercase"}}>Class {c}</div>
                <div style={{fontSize:13,fontWeight:700,color:tc?"#1e3a5f":"#cbd5e1",marginTop:2}}>{tc?tc.name:"Not Assigned"}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Teacher cards */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(300px,1fr))",gap:13}}>
        {filtered.map(t=>(
          <div key={t.id} className="card card-hover" style={{padding:16,border:"1.5px solid #e2e8f0"}} onClick={()=>setModal({mode:"view",data:{...t}})}>
            <div style={{display:"flex",alignItems:"center",gap:11,marginBottom:10}}>
              <Avatar name={t.name} size={44}/>
              <div style={{flex:1}}>
                <div style={{fontWeight:800,fontSize:14,color:"#0f172a"}}>{t.name}</div>
                <div style={{fontSize:11,color:"#64748b",fontWeight:600}}>{t.empNo}</div>
                <div style={{display:"flex",gap:5,marginTop:4,flexWrap:"wrap"}}>
                  <Tag label={t.designation} color="#065f46" bg="#d1fae5"/>
                  {t.classInCharge&&<Tag label={`Incharge: ${t.classInCharge}-${t.section||"A"}`} color="#1e3a5f" bg="#dbeafe"/>}
                </div>
              </div>
            </div>
            <div style={{borderTop:"1px solid #f1f5f9",paddingTop:9,display:"flex",flexDirection:"column",gap:2}}>
              <div style={{fontSize:12,color:"#475569"}}><b>Subjects:</b> {(t.subjects||[]).join(", ")||"—"}</div>
              <div style={{fontSize:12,color:"#475569"}}>📞 {t.phone}</div>
              <div style={{fontSize:12,color:"#475569"}}><b>Qual:</b> {t.qualification||"—"}</div>
              {t.createdByEmail&&<div style={{fontSize:11,color:"#94a3b8",fontWeight:700}}>Created by: {t.createdByName || t.createdByEmail}</div>}
            </div>
          </div>
        ))}
        {filtered.length===0&&<div className="card" style={{gridColumn:"1/-1",textAlign:"center",padding:48,color:"#94a3b8",fontSize:14}}>No teachers found.</div>}
      </div>

      {modal&&(
        <Modal onClose={()=>setModal(null)} wide>
          <MHead title={modal.mode==="add"?"Add New Teacher":modal.data.name} sub={modal.mode!=="add"?`${modal.data.empNo} · ${modal.data.designation}`:null} onClose={()=>setModal(null)}/>
          <TeacherForm data={modal.data} mode={modal.mode} onSave={handleSave} onDelete={handleDelete} onClose={()=>setModal(null)} onEdit={()=>setModal(p=>({...p,mode:"edit"}))}/>
        </Modal>
      )}
    </div>
  );
}

function TeacherForm({data,mode,onSave,onDelete,onClose,onEdit}) {
  const [form,setForm] = useState({...data,subjects:data.subjects||[]});
  const s=(k,v)=>setForm(p=>({...p,[k]:v}));
  const editing=mode==="add"||mode==="edit";
  const toggleSubj=(sub)=>setForm(p=>({...p,subjects:p.subjects.includes(sub)?p.subjects.filter(x=>x!==sub):[...p.subjects,sub]}));

  const RV=({label,k,full})=><F.wrap label={label} full={full}><div style={{fontSize:14,fontWeight:600,color:form[k]?"#0f172a":"#cbd5e1",padding:"4px 0"}}>{form[k]||"—"}</div></F.wrap>;

  return (
    <>
      <div style={{padding:"20px 26px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        {editing?<>
          <div style={{gridColumn:"1/-1",fontSize:11,fontWeight:800,color:"#065f46",textTransform:"uppercase",letterSpacing:".07em",borderBottom:"2px solid #d1fae5",paddingBottom:6}}>👨‍🏫 Teacher Information</div>
          <F.input label="Full Name *" full value={form.name||""} onChange={e=>s("name",e.target.value)} placeholder="e.g. Mrs. Gurpreet Dhaliwal"/>
          <F.input label="Employee No." value={form.empNo||""} onChange={e=>s("empNo",e.target.value)} placeholder="GNSS/TCH/011"/>
          <F.sel label="Gender" value={form.gender||"Male"} onChange={e=>s("gender",e.target.value)}>{["Male","Female","Other"].map(o=><option key={o}>{o}</option>)}</F.sel>
          <F.input label="Date of Birth" type="date" value={form.dob||""} onChange={e=>s("dob",e.target.value)}/>
          <F.input label="Phone *" type="tel" value={form.phone||""} onChange={e=>s("phone",e.target.value)} placeholder="9876XXXXXX"/>
          <F.input label="Email" type="email" value={form.email||""} onChange={e=>s("email",e.target.value)} placeholder="teacher@gnss.edu.in"/>
          <F.input label="Qualification" full value={form.qualification||""} onChange={e=>s("qualification",e.target.value)} placeholder="e.g. M.Sc Mathematics, B.Ed"/>
          <F.sel label="Designation" value={form.designation||"Teacher"} onChange={e=>s("designation",e.target.value)}>{["PRT","TGT","PGT","Senior Teacher","Teacher","Head Teacher","Coordinator"].map(o=><option key={o}>{o}</option>)}</F.sel>
          <F.input label="Experience" value={form.experience||""} onChange={e=>s("experience",e.target.value)} placeholder="e.g. 5 years"/>
          <F.input label="Salary (₹/month)" type="number" value={form.salary||""} onChange={e=>s("salary",e.target.value)} placeholder="30000"/>
          <F.input label="Joining Date" type="date" value={form.admDate||""} onChange={e=>s("admDate",e.target.value)}/>
          <F.input label="Address" value={form.address||""} onChange={e=>s("address",e.target.value)} placeholder="City"/>

          <div style={{gridColumn:"1/-1",fontSize:11,fontWeight:800,color:"#065f46",textTransform:"uppercase",letterSpacing:".07em",borderBottom:"2px solid #d1fae5",paddingBottom:6,marginTop:4}}>📚 Class Assignment & Subjects</div>
          <F.sel label="Class Incharge" value={form.classInCharge||""} onChange={e=>s("classInCharge",e.target.value)}>
            <option value="">— Not Assigned —</option>
            {CLASSES.map(c=><option key={c}>{c}</option>)}
          </F.sel>
          <F.sel label="Section" value={form.section||"A"} onChange={e=>s("section",e.target.value)}>{SECTIONS.map(o=><option key={o}>{o}</option>)}</F.sel>
          <div style={{gridColumn:"1/-1"}}>
            <div style={{fontSize:11,fontWeight:700,color:"#64748b",textTransform:"uppercase",letterSpacing:".05em",marginBottom:8}}>Subjects Taught (select all that apply)</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:7}}>
              {SUBJECTS.map(sub=>(
                <label key={sub} style={{display:"flex",alignItems:"center",gap:5,padding:"5px 10px",borderRadius:7,border:`1.5px solid ${form.subjects.includes(sub)?"#2563eb":"#e2e8f0"}`,background:form.subjects.includes(sub)?"#dbeafe":"#f8fafc",cursor:"pointer",fontSize:12.5,fontWeight:600,color:form.subjects.includes(sub)?"#1e3a5f":"#64748b"}}>
                  <input type="checkbox" checked={form.subjects.includes(sub)} onChange={()=>toggleSubj(sub)} style={{display:"none"}}/>
                  {form.subjects.includes(sub)?"✓ ":""}{sub}
                </label>
              ))}
            </div>
          </div>
        </>:<>
          <RV label="Employee No." k="empNo"/>
          <RV label="Gender" k="gender"/>
          <RV label="Date of Birth" k="dob"/>
          <RV label="Phone" k="phone"/>
          <RV label="Email" k="email" full/>
          <RV label="Qualification" k="qualification" full/>
          <RV label="Designation" k="designation"/>
          <RV label="Experience" k="experience"/>
          <RV label="Monthly Salary" k="salary"/>
          <RV label="Joining Date" k="admDate"/>
          <RV label="Address" k="address"/>
          <RV label="Class Incharge" k="classInCharge"/>
          <RV label="Section" k="section"/>
          <F.wrap label="Subjects Taught" full>
            <div style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:2}}>{(form.subjects||[]).map(s=><Tag key={s} label={s} color="#065f46" bg="#d1fae5"/>)}</div>
          </F.wrap>
        </>}
        {!editing && <ProfileMetaBlock record={form} />}
      </div>
      {editing
        ?<MFoot onClose={onClose} onSave={()=>{if(!form.name){alert("Name is required.");return;}onSave(form);}} saveLabel={mode==="add"?"Add Teacher":"Save Changes"} danger={mode==="edit"} onDanger={()=>onDelete(form.id)} dangerLabel="Delete Teacher"/>
        :<div style={{padding:"14px 26px 22px",display:"flex",gap:10,borderTop:"1px solid #f1f5f9"}}>
          <button className="btn-p" onClick={onEdit}><Icon n="edit" s={14}/>Edit</button>
          <button className="btn-d" onClick={()=>onDelete(form.id)}><Icon n="trash" s={14}/>Delete</button>
          <button className="btn-g" onClick={onClose}>Close</button>
        </div>}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════
   STAFF
═══════════════════════════════════════════════════════════════ */
function StaffTab({staff,saveStaff,cfDefs,userProfile,currentUser}) {
  const [q,setQ] = useState("");
  const [roleFilter,setRoleFilter] = useState("All");
  const [modal,setModal] = useState(null);
  const BLANK = {empNo:"",name:"",role:"Peon",gender:"Male",dob:"",phone:"",email:"",admDate:todayStr,address:"",qualification:"",salary:"",customFields:{}};
  const role = String(userProfile?.role || "staff").toLowerCase();
  const elevated = roleIsElevated(role);
  const ownStaff = findOwnStaffRecord(staff, userProfile, currentUser);
  const visibleStaff = role === "staff" ? (ownStaff ? [ownStaff] : []) : staff;

  const roles=["All",...[...new Set(visibleStaff.map(s=>s.role))]];
  const filtered=visibleStaff.filter(s=>(roleFilter==="All"||s.role===roleFilter)&&(!q||String((s.name||"")+(s.empNo||"")+(s.phone||"")+(s.role||"")).toLowerCase().includes(q.toLowerCase())));

  const handleSave=async(data)=>{
    if (!elevated && !(ownStaff && String(data.id) === String(ownStaff.id))) {
      alert("Staff can edit only their own profile here. Principal/Admin can edit all staff records.");
      return;
    }
    let next;
    if(modal.mode==="add") next=[...staff,{...data,id:"st"+Date.now(),createdBy:currentUser?.uid,createdByEmail:currentUser?.email,createdAt:new Date().toISOString()}];
    else next=staff.map(s=>s.id===data.id?{...data,updatedBy:currentUser?.email,updatedAt:new Date().toISOString()}:s);
    await saveStaff(next);setModal(null);
  };
  const handleDelete=async(id)=>{
    if(!elevated) return alert("Only principal/admin can delete staff records.");
    if(!window.confirm("Delete this staff record?"))return;
    await saveStaff(staff.filter(s=>s.id!==id));setModal(null);
  };

  const ROLE_COLORS = {"Principal":["#7c3aed","#f3e8ff"],"Vice Principal":["#1e3a5f","#dbeafe"],"Administrative Officer":["#065f46","#d1fae5"],"Accountant":["#92400e","#fef3c7"],"Librarian":["#9a3412","#ffedd5"],"Security Guard":["#374151","#f3f4f6"]};
  const rc=(role)=>ROLE_COLORS[role]||["#374151","#f3f4f6"];

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <div style={{position:"relative",flex:1,minWidth:200,maxWidth:320}}>
          <span style={{position:"absolute",left:10,top:"50%",transform:"translateY(-50%)",color:"#94a3b8"}}><Icon n="search" s={15}/></span>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search staff…" className="f-inp" style={{paddingLeft:34,width:"100%",padding:"9px 12px 9px 34px",border:"1.5px solid #e2e8f0",borderRadius:8,fontSize:13,background:"#f8fafc",outline:"none"}}/>
        </div>
        <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
          {roles.map(r=><button key={r} className={`chip-cls${roleFilter===r?" on":""}`} onClick={()=>setRoleFilter(r)}>{r}</button>)}
        </div>
        {elevated && <button className="btn-p" style={{marginLeft:"auto"}} onClick={()=>setModal({mode:"add",data:{...BLANK,customFields:{}}})}><Icon n="plus" s={15}/>Add Staff</button>}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:13}}>
        {filtered.map(st=>{
          const [col,bg]=rc(st.role);
          return (
            <div key={st.id} className="card card-hover" style={{padding:16,border:"1.5px solid #e2e8f0"}} onClick={()=>setModal({mode:"view",data:{...st}})}>
              <div style={{display:"flex",alignItems:"center",gap:11,marginBottom:10}}>
                <Avatar name={st.name} size={44}/>
                <div style={{flex:1}}>
                  <div style={{fontWeight:800,fontSize:14,color:"#0f172a"}}>{st.name}</div>
                  <div style={{fontSize:11,color:"#64748b",fontWeight:600}}>{st.empNo}</div>
                  <div style={{marginTop:4}}><Tag label={st.role} color={col} bg={bg}/></div>
                </div>
              </div>
              <div style={{borderTop:"1px solid #f1f5f9",paddingTop:9,display:"flex",flexDirection:"column",gap:2}}>
                <div style={{fontSize:12,color:"#475569"}}>📞 {st.phone||"—"}</div>
                <div style={{fontSize:12,color:"#475569"}}><b>Joined:</b> {st.admDate||"—"}</div>
                {st.createdByEmail&&<div style={{fontSize:11,color:"#94a3b8",fontWeight:700}}>Created by: {st.createdByName || st.createdByEmail}</div>}
                {cfDefs.filter(cf=>st.customFields?.[cf.id]).map(cf=>(
                  <div key={cf.id} style={{fontSize:11.5,color:"#64748b"}}><b>{cf.label}:</b> {st.customFields[cf.id]}</div>
                ))}
              </div>
            </div>
          );
        })}
        {filtered.length===0&&<div className="card" style={{gridColumn:"1/-1",textAlign:"center",padding:48,color:"#94a3b8",fontSize:14}}>No staff found.</div>}
      </div>

      {modal&&(
        <Modal onClose={()=>setModal(null)} wide>
          <MHead title={modal.mode==="add"?"Add Staff Member":modal.data.name} sub={modal.mode!=="add"?`${modal.data.empNo} · ${modal.data.role}`:null} onClose={()=>setModal(null)}/>
          <StaffForm data={modal.data} mode={modal.mode} cfDefs={cfDefs} onSave={handleSave} onDelete={handleDelete} onClose={()=>setModal(null)} onEdit={()=>setModal(p=>({...p,mode:"edit"}))}/>
        </Modal>
      )}
    </div>
  );
}

function StaffForm({data,mode,cfDefs,onSave,onDelete,onClose,onEdit}) {
  const [form,setForm]=useState({...data,customFields:{...(data.customFields||{})}});
  const s=(k,v)=>setForm(p=>({...p,[k]:v}));
  const setCF=(id,v)=>setForm(p=>({...p,customFields:{...p.customFields,[id]:v}}));
  const editing=mode==="add"||mode==="edit";

  const RV=({label,k,full})=><F.wrap label={label} full={full}><div style={{fontSize:14,fontWeight:600,color:form[k]?"#0f172a":"#cbd5e1",padding:"4px 0"}}>{form[k]||"—"}</div></F.wrap>;

  return (
    <>
      <div style={{padding:"20px 26px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        {editing?<>
          <div style={{gridColumn:"1/-1",fontSize:11,fontWeight:800,color:"#6b21a8",textTransform:"uppercase",letterSpacing:".07em",borderBottom:"2px solid #f3e8ff",paddingBottom:6}}>🏢 Staff Information</div>
          <F.input label="Full Name *" full value={form.name||""} onChange={e=>s("name",e.target.value)} placeholder="e.g. Mr. Ramesh Chand"/>
          <F.input label="Employee No." value={form.empNo||""} onChange={e=>s("empNo",e.target.value)} placeholder="GNSS/STF/007"/>
          <F.sel label="Role / Designation *" full value={form.role||"Peon"} onChange={e=>s("role",e.target.value)}>{STAFF_ROLES.map(o=><option key={o}>{o}</option>)}</F.sel>
          <F.sel label="Gender" value={form.gender||"Male"} onChange={e=>s("gender",e.target.value)}>{["Male","Female","Other"].map(o=><option key={o}>{o}</option>)}</F.sel>
          <F.input label="Date of Birth" type="date" value={form.dob||""} onChange={e=>s("dob",e.target.value)}/>
          <F.input label="Phone" type="tel" value={form.phone||""} onChange={e=>s("phone",e.target.value)} placeholder="9876XXXXXX"/>
          <F.input label="Email" type="email" value={form.email||""} onChange={e=>s("email",e.target.value)} placeholder="staff@gnss.edu.in"/>
          <F.input label="Qualification" full value={form.qualification||""} onChange={e=>s("qualification",e.target.value)} placeholder="e.g. B.Com, M.Com"/>
          <F.input label="Monthly Salary (₹)" type="number" value={form.salary||""} onChange={e=>s("salary",e.target.value)} placeholder="15000"/>
          <F.input label="Joining Date" type="date" value={form.admDate||""} onChange={e=>s("admDate",e.target.value)}/>
          <F.input label="Address" full value={form.address||""} onChange={e=>s("address",e.target.value)} placeholder="City"/>

          {cfDefs.length>0&&<>
            <div style={{gridColumn:"1/-1",fontSize:11,fontWeight:800,color:"#6b21a8",textTransform:"uppercase",letterSpacing:".07em",borderBottom:"2px solid #f3e8ff",paddingBottom:6,marginTop:4}}>⚙️ Custom Fields</div>
            {cfDefs.map(cf=>(
              <F.input key={cf.id} label={cf.label} value={form.customFields?.[cf.id]||""} onChange={e=>setCF(cf.id,e.target.value)} placeholder={cf.placeholder||""}/>
            ))}
          </>}
        </>:<>
          <RV label="Employee No." k="empNo"/>
          <RV label="Role" k="role"/>
          <RV label="Gender" k="gender"/>
          <RV label="Date of Birth" k="dob"/>
          <RV label="Phone" k="phone"/>
          <RV label="Email" k="email"/>
          <RV label="Qualification" k="qualification"/>
          <RV label="Monthly Salary (₹)" k="salary"/>
          <RV label="Joining Date" k="admDate"/>
          <RV label="Address" k="address"/>
          {cfDefs.filter(cf=>form.customFields?.[cf.id]).map(cf=>(
            <F.wrap key={cf.id} label={cf.label}><div style={{fontSize:14,fontWeight:600,color:"#0f172a"}}>{form.customFields[cf.id]}</div></F.wrap>
          ))}
        </>}
        {!editing && <ProfileMetaBlock record={form} />}
      </div>
      {editing
        ?<MFoot onClose={onClose} onSave={()=>{if(!form.name){alert("Name is required.");return;}onSave(form);}} saveLabel={mode==="add"?"Add Staff Member":"Save Changes"} danger={mode==="edit"} onDanger={()=>onDelete(form.id)} dangerLabel="Delete Staff"/>
        :<div style={{padding:"14px 26px 22px",display:"flex",gap:10,borderTop:"1px solid #f1f5f9"}}>
          <button className="btn-p" onClick={onEdit}><Icon n="edit" s={14}/>Edit</button>
          <button className="btn-d" onClick={()=>onDelete(form.id)}><Icon n="trash" s={14}/>Delete</button>
          <button className="btn-g" onClick={onClose}>Close</button>
        </div>}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ATTENDANCE
═══════════════════════════════════════════════════════════════ */
function AttendanceTab({students,teachers,staff,attendance,teacherAttendance,staffAttendance,markAtt,markTeacherAtt,markStaffAtt,userProfile,currentUser}) {
  const role = String(userProfile?.role || "staff").toLowerCase();
  const elevated = roleIsElevated(role);
  const isTeacher = role === "teacher";
  const isStudent = role === "student";
  const isStaff = role === "staff";
  const uid = currentUser?.uid || userProfile?.uid || "";
  const email = String(currentUser?.email || userProfile?.email || "").toLowerCase();
  const teacherAssignment = getTeacherAssignment(teachers, userProfile, currentUser);
  const linkedStudent = useMemo(() => findOwnStudentRecord(students, userProfile, currentUser), [students, uid, email, userProfile?.studentId, userProfile?.linkedStudentId, userProfile?.childStudentId, userProfile?.childId, userProfile?.linkIdentifier, userProfile?.admNo]);
  const ownTeacher = useMemo(() => findOwnTeacherRecord(teachers, userProfile, currentUser), [teachers, uid, email]);
  const ownStaff = useMemo(() => findOwnStaffRecord(staff, userProfile, currentUser), [staff, uid, email]);

  const possibleStudentIds = useMemo(() => getStudentIdentityKeys(linkedStudent || {}, userProfile, currentUser), [linkedStudent?.id, linkedStudent?.admNo, linkedStudent?.uid, linkedStudent?.linkedUserUid, userProfile?.studentId, userProfile?.linkedStudentId, userProfile?.childStudentId, userProfile?.childId, userProfile?.linkIdentifier, userProfile?.admNo, uid]);

  const getStudentAttendanceKey = (records = {}) => {
    if (!isStudent) return linkedStudent?.id;
    return possibleStudentIds.find((id) => records && records[id] !== undefined) || possibleStudentIds[0] || linkedStudent?.id;
  };
  const [mode, setMode] = useState("students");
  const [cls,setCls] = useState(linkedStudent?.cls || teacherAssignment.cls || CLASSES[3]);
  const [sec,setSec] = useState(linkedStudent?.sec || teacherAssignment.sec || "A");
  const [date,setDate] = useState(todayStr);
  const allowedModes = elevated ? ["students", "teachers", "staff"] : role === "teacher" ? ["students", "teachers"] : role === "student" ? ["students"] : role === "staff" ? ["staff"] : [];
  const readOnlyAttendance = isStudent || (isTeacher && mode === "teachers") || isStaff;

  useEffect(() => {
    if (role === "teacher" && teacherAssignment.cls) {
      setCls(teacherAssignment.cls);
      setSec(teacherAssignment.sec || "A");
    }
    if (role === "student" && linkedStudent) {
      setCls(linkedStudent.cls || linkedStudent.class || "1st");
      setSec(linkedStudent.sec || linkedStudent.section || "A");
    }
    if (!allowedModes.includes(mode)) setMode(allowedModes[0] || "students");
  }, [role, teacherAssignment.cls, teacherAssignment.sec, linkedStudent?.id, ownTeacher?.id, ownStaff?.id]);

  const monthDates = useMemo(() => getMonthDatesFromBase(date), [date]);
  const activeAttendance = mode === "students" ? attendance : mode === "teachers" ? teacherAttendance : staffAttendance;
  const activeRecords = activeAttendance[date] || {};

  const members = useMemo(() => {
    if (!allowedModes.includes(mode)) return [];
    if (mode === "students") {
      if (isStudent) {
        if (!linkedStudent) return [];
        return [{ ...linkedStudent, id: getStudentAttendanceKey(attendance[date] || {}) || linkedStudent.id }];
      }
      return students
        .filter((s) => s.cls === cls && s.sec === sec)
        .filter((s) => elevated || teacherCanManageStudentRecord(s, teachers, userProfile, currentUser))
        .sort((a,b)=>String(a.roll || "").localeCompare(String(b.roll || ""), undefined, {numeric:true}));
    }
    if (mode === "teachers") return elevated ? [...teachers].sort((a,b)=>a.name.localeCompare(b.name)) : (isTeacher && ownTeacher ? [ownTeacher] : []);
    return elevated ? [...staff].sort((a,b)=>a.name.localeCompare(b.name)) : (isStaff && ownStaff ? [ownStaff] : []);
  }, [mode, students, teachers, staff, cls, sec, elevated, userProfile, currentUser, isStudent, isTeacher, isStaff, linkedStudent, ownTeacher, ownStaff]);

  const mark = (id, status) => {
    if (mode === "students") return markAtt(id, date, status);
    if (mode === "teachers") return markTeacherAtt(id, date, status);
    return markStaffAtt(id, date, status);
  };

  const P = members.filter((m) => activeRecords[m.id] === "P").length;
  const A = members.filter((m) => activeRecords[m.id] === "A").length;
  const L = members.filter((m) => activeRecords[m.id] === "L").length;
  const marked = P + A + L;
  const dayPct = marked ? Math.round((P / marked) * 100) : 0;

  const buildRows = () => members.map((m) => ({
    Type: mode,
    Name: m.name,
    Class: mode === "students" ? `${m.cls || ""}-${m.sec || ""}` : (m.designation || m.role || ""),
    Phone: m.phone || "",
    PresentDays: monthDates.filter((d) => activeAttendance[d]?.[(isStudent && mode === "students") ? (possibleStudentIds.find((id) => activeAttendance[d]?.[id] !== undefined) || m.id) : m.id] === "P").length,
    AbsentDays: monthDates.filter((d) => activeAttendance[d]?.[(isStudent && mode === "students") ? (possibleStudentIds.find((id) => activeAttendance[d]?.[id] !== undefined) || m.id) : m.id] === "A").length,
    LeaveDays: monthDates.filter((d) => activeAttendance[d]?.[(isStudent && mode === "students") ? (possibleStudentIds.find((id) => activeAttendance[d]?.[id] !== undefined) || m.id) : m.id] === "L").length,
    AttendancePercent: `${calcAttendancePercent(activeAttendance, (isStudent && mode === "students") ? (possibleStudentIds.find((id) => monthDates.some((d) => activeAttendance[d]?.[id] !== undefined)) || m.id) : m.id, monthDates)}%`,
  }));

  const exportCsv = () => downloadCsvFile(`${mode}_monthly_attendance_${date.slice(0,7)}.csv`, buildRows());
  const exportPdf = () => printReportPdf(`${mode.toUpperCase()} Monthly Attendance Report (${date.slice(0,7)})`, buildRows());

  const sendWhatsAppAlert = (person) => {
    const phone = String(person.phone || "").replace(/\D/g, "");
    if (!phone) {
      alert("No phone number found for this record.");
      return;
    }
    const status = activeRecords[person.id] || "not marked";
    const pct = calcAttendancePercent(activeAttendance, person.id, monthDates);
    const msg = `Attendance update from ${SCHOOL.name}: ${person.name} is marked ${status} on ${date}. Monthly attendance: ${pct}%.`;
    const waPhone = phone.length === 10 ? `91${phone}` : phone;
    window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  if (!allowedModes.length) {
    return <AccessDenied message="Attendance can be viewed by linked students and updated only by the allotted class teacher, principal, or admin." />;
  }

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <div>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:23,fontWeight:800,color:"#0f172a"}}>Attendance</div>
          <div style={{fontSize:12,color:"#64748b",fontWeight:700,marginTop:2}}>{readOnlyAttendance ? "View your own attendance. Editing is locked for students." : "Mark students, teachers and staff with monthly reports."}</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <button className="btn-g" onClick={exportCsv}>📅 Export Excel/CSV</button>
          <button className="btn-p" onClick={exportPdf}>📄 Export PDF</button>
        </div>
      </div>

      <div className="card" style={{padding:16,display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        {allowedModes.map((m) => (
          <button key={m} onClick={() => setMode(m)} className={`tab-pill ${mode === m ? "on" : ""}`} style={{textTransform:"capitalize"}}>
            {m === "students" ? "🎓 Students" : m === "teachers" ? "👨‍🏫 Teachers" : "🧑‍💼 Staff"}
          </button>
        ))}
        <div style={{width:1,height:28,background:"#e2e8f0",margin:"0 4px"}} />
        <F.input label="Date" type="date" value={date} onChange={(e)=>setDate(e.target.value)} />
        {mode === "students" && !isStudent && (
          <>
            <F.sel label="Class" value={cls} disabled={!elevated && role === "teacher"} onChange={(e)=>setCls(e.target.value)}>{CLASSES.map(c=><option key={c}>{c}</option>)}</F.sel>
            <F.sel label="Section" value={sec} disabled={!elevated && role === "teacher"} onChange={(e)=>setSec(e.target.value)}>{SECTIONS.map(s=><option key={s}>{s}</option>)}</F.sel>
          </>
        )}
        {mode === "students" && isStudent && linkedStudent && (
          <div style={{fontSize:12,fontWeight:900,color:"#1e3a5f",background:"#eff6ff",border:"1px solid #bfdbfe",borderRadius:10,padding:"9px 12px"}}>
            Viewing: Class {linkedStudent.cls || linkedStudent.class || "-"}-{linkedStudent.sec || linkedStudent.section || "-"} · Roll {linkedStudent.roll || "-"}
          </div>
        )}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(120px,1fr))",gap:12}}>
        {[["Present",P,"#16a34a","#f0fdf4"],["Absent",A,"#dc2626","#fef2f2"],["Leave",L,"#d97706","#fffbeb"],["Day %",`${dayPct}%`,dayPct>=75?"#16a34a":"#dc2626",dayPct>=75?"#f0fdf4":"#fef2f2"]].map(([l,v,c,bg])=>(
          <div key={l} className="card" style={{padding:16,background:bg}}>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:28,fontWeight:800,color:c}}>{v}</div>
            <div style={{fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".05em"}}>{l}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{overflow:"hidden"}}>
        <div style={{padding:"13px 18px",borderBottom:"1px solid #f1f5f9",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:800,color:"#0f172a",textTransform:"capitalize"}}>{mode} Attendance</div>
          <div style={{fontSize:12,color:"#64748b",fontWeight:700}}>{members.length} records</div>
        </div>

        {members.length === 0 ? (
          <div style={{padding:48,textAlign:"center",color:"#94a3b8",fontWeight:700}}>{isStudent ? "No linked student profile/attendance found yet. Save your profile in My Information, then ask your class teacher/admin to mark attendance." : "No records found."}</div>
        ) : (
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead>
              <tr style={{background:"#f8fafc"}}>
                <th style={{padding:"10px 16px",textAlign:"left",fontSize:11,color:"#94a3b8",textTransform:"uppercase"}}>Name</th>
                <th style={{padding:"10px 12px",textAlign:"left",fontSize:11,color:"#94a3b8",textTransform:"uppercase"}}>Details</th>
                <th style={{padding:"10px 12px",textAlign:"center",fontSize:11,color:"#94a3b8",textTransform:"uppercase"}}>Monthly %</th>
                <th style={{padding:"10px 12px",textAlign:"center",fontSize:11,color:"#94a3b8",textTransform:"uppercase"}}>Mark</th>
                <th style={{padding:"10px 12px",textAlign:"center",fontSize:11,color:"#94a3b8",textTransform:"uppercase"}}>Alert</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const attendanceKey = (isStudent && mode === "students") ? (getStudentAttendanceKey(activeRecords) || m.id) : m.id;
                const status = activeRecords[attendanceKey];
                const pct = calcAttendancePercent(activeAttendance, attendanceKey, monthDates);
                return (
                  <tr key={m.id} className="tr" style={{borderBottom:"1px solid #f1f5f9"}}>
                    <td style={{padding:"12px 16px"}}>
                      <div style={{display:"flex",alignItems:"center",gap:10}}>
                        <Avatar name={m.name} size={34}/>
                        <div>
                          <div style={{fontWeight:800,fontSize:13,color:"#0f172a"}}>{m.name}</div>
                          <div style={{fontSize:11,color:"#94a3b8",fontWeight:700}}>{m.phone || "No phone"}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{padding:"12px",fontSize:12,color:"#64748b",fontWeight:700}}>
                      {mode === "students" ? `Class ${m.cls}-${m.sec} · Roll ${m.roll || "-"}` : (m.designation || m.role || "GNSS")}
                    </td>
                    <td style={{padding:"12px",textAlign:"center"}}>
                      <div style={{display:"inline-flex",alignItems:"center",gap:6}}>
                        <Ring pct={pct} size={38} sw={4}/>
                        <span style={{fontWeight:900,color:pct>=75?"#16a34a":pct>=50?"#d97706":"#dc2626"}}>{pct}%</span>
                      </div>
                    </td>
                    <td style={{padding:"12px",textAlign:"center"}}>
                      <div style={{display:"inline-flex",gap:6}}>
                        {["P","A","L"].map((st) => (
                          <button
                            key={st}
                            className={`att-btn ${st} ${status === st ? "on" : ""}`}
                            onClick={() => !readOnlyAttendance && mark(attendanceKey, st)}
                            disabled={readOnlyAttendance}
                            title={readOnlyAttendance ? "Students can view attendance only" : (st === "P" ? "Present" : st === "A" ? "Absent" : "Leave")}
                            style={readOnlyAttendance ? {cursor:"not-allowed",opacity:status === st ? 1 : .45} : undefined}
                          >{st}</button>
                        ))}
                      </div>
                    </td>
                    <td style={{padding:"12px",textAlign:"center"}}>
                      {readOnlyAttendance ? <span style={{fontSize:11,fontWeight:800,color:"#64748b"}}>View only</span> : <button className="btn-g" style={{padding:"6px 10px",fontSize:12}} onClick={() => sendWhatsAppAlert(m)}><Icon n="wa" s={14}/>Alert</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   REPORTS
═══════════════════════════════════════════════════════════════ */
function ReportsTab({students,teachers,staff,attendance,teacherAttendance,staffAttendance}) {
  const [mode,setMode]=useState("students");
  const [cls,setCls]=useState(CLASSES[3]);
  const [sec,setSec]=useState("A");
  const [month,setMonth]=useState(todayStr.slice(0,7));

  const monthBase = `${month}-01`;
  const monthDates = useMemo(() => getMonthDatesFromBase(monthBase), [monthBase]);
  const activeAttendance = mode === "students" ? attendance : mode === "teachers" ? teacherAttendance : staffAttendance;

  const members = useMemo(() => {
    if (mode === "students") return students.filter((s)=>s.cls===cls && s.sec===sec).sort((a,b)=>String(a.roll || "").localeCompare(String(b.roll || ""), undefined, {numeric:true}));
    if (mode === "teachers") return [...teachers].sort((a,b)=>a.name.localeCompare(b.name));
    return [...staff].sort((a,b)=>a.name.localeCompare(b.name));
  }, [mode, students, teachers, staff, cls, sec]);

  const rows = members.map((m) => ({
    Type: mode,
    Name: m.name,
    Details: mode === "students" ? `Class ${m.cls}-${m.sec} Roll ${m.roll || ""}` : (m.designation || m.role || ""),
    Phone: m.phone || "",
    Present: monthDates.filter((d)=>activeAttendance[d]?.[m.id]==="P").length,
    Absent: monthDates.filter((d)=>activeAttendance[d]?.[m.id]==="A").length,
    Leave: monthDates.filter((d)=>activeAttendance[d]?.[m.id]==="L").length,
    AttendancePercent: `${calcAttendancePercent(activeAttendance, m.id, monthDates)}%`,
  }));

  const avg = rows.length ? Math.round(rows.reduce((sum,r)=>sum + Number(String(r.AttendancePercent).replace("%","")),0)/rows.length) : 0;
  const lowCount = rows.filter((r)=>Number(String(r.AttendancePercent).replace("%","")) < 75).length;

  const sendMonthlyWhatsApp = (member) => {
    const phone = String(member.phone || "").replace(/\D/g, "");
    if (!phone) return alert("No phone number found.");
    const pct = calcAttendancePercent(activeAttendance, member.id, monthDates);
    const msg = `Monthly attendance report from ${SCHOOL.name}: ${member.name} has ${pct}% attendance for ${month}. ${pct < 75 ? "Attendance is below 75%, please contact school." : "Thank you."}`;
    window.open(`https://wa.me/${phone.length === 10 ? "91" + phone : phone}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:23,fontWeight:800,color:"#0f172a"}}>Reports</div>
          <div style={{fontSize:12,color:"#64748b",fontWeight:700,marginTop:2}}>Monthly attendance report with PDF/Excel export.</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <button className="btn-g" onClick={()=>downloadCsvFile(`${mode}_attendance_${month}.csv`, rows)}>📅 Export Excel/CSV</button>
          <button className="btn-p" onClick={()=>printReportPdf(`${mode.toUpperCase()} Attendance Report ${month}`, rows)}>📄 Export PDF</button>
        </div>
      </div>

      <div className="card" style={{padding:16,display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        {["students","teachers","staff"].map((m)=>(
          <button key={m} className={`tab-pill ${mode===m?"on":""}`} onClick={()=>setMode(m)} style={{textTransform:"capitalize"}}>{m}</button>
        ))}
        <F.input label="Month" type="month" value={month} onChange={(e)=>setMonth(e.target.value)} />
        {mode === "students" && (
          <>
            <F.sel label="Class" value={cls} onChange={e=>setCls(e.target.value)}>{CLASSES.map(c=><option key={c}>{c}</option>)}</F.sel>
            <F.sel label="Section" value={sec} onChange={e=>setSec(e.target.value)}>{SECTIONS.map(s=><option key={s}>{s}</option>)}</F.sel>
          </>
        )}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(120px,1fr))",gap:12}}>
        {[["Average",`${avg}%`,avg>=75?"#16a34a":"#dc2626",avg>=75?"#f0fdf4":"#fef2f2"],["Records",rows.length,"#1e3a5f","#eff6ff"],["Below 75%",lowCount,"#dc2626","#fef2f2"],["Month",month,"#92400e","#fef3c7"]].map(([l,v,c,bg])=>(
          <div key={l} className="card" style={{padding:16,background:bg}}>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:26,fontWeight:800,color:c}}>{v}</div>
            <div style={{fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".05em"}}>{l}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{overflow:"hidden"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr style={{background:"#f8fafc"}}>{["Name","Details","P","A","L","%","WhatsApp"].map(h=><th key={h} style={{padding:"10px 12px",fontSize:11,color:"#94a3b8",textAlign:h==="Name"||h==="Details"?"left":"center",textTransform:"uppercase"}}>{h}</th>)}</tr></thead>
          <tbody>
            {members.map((m)=>{
              const p=monthDates.filter((d)=>activeAttendance[d]?.[m.id]==="P").length;
              const a=monthDates.filter((d)=>activeAttendance[d]?.[m.id]==="A").length;
              const l=monthDates.filter((d)=>activeAttendance[d]?.[m.id]==="L").length;
              const pct=calcAttendancePercent(activeAttendance,m.id,monthDates);
              return <tr key={m.id} className="tr" style={{borderBottom:"1px solid #f1f5f9"}}>
                <td style={{padding:"11px 12px",fontWeight:800}}>{m.name}</td>
                <td style={{padding:"11px 12px",fontSize:12,color:"#64748b",fontWeight:700}}>{mode==="students"?`Class ${m.cls}-${m.sec} Roll ${m.roll || ""}`:(m.designation || m.role || "")}</td>
                <td style={{padding:"11px 12px",textAlign:"center",color:"#16a34a",fontWeight:900}}>{p}</td>
                <td style={{padding:"11px 12px",textAlign:"center",color:"#dc2626",fontWeight:900}}>{a}</td>
                <td style={{padding:"11px 12px",textAlign:"center",color:"#d97706",fontWeight:900}}>{l}</td>
                <td style={{padding:"11px 12px",textAlign:"center",fontWeight:900,color:pct>=75?"#16a34a":pct>=50?"#d97706":"#dc2626"}}>{pct}%</td>
                <td style={{padding:"11px 12px",textAlign:"center"}}><button className="btn-g" style={{padding:"5px 10px",fontSize:12}} onClick={()=>sendMonthlyWhatsApp(m)}><Icon n="wa" s={14}/>Send</button></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   EXAM RESULTS — Class-wise + Subject-wise marks
═══════════════════════════════════════════════════════════════ */
const EXAM_TYPES = ["Unit Test", "Mid-Term", "Final", "Monthly Test", "Practical", "Other"];

const calcGrade = (pct) => {
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  if (pct >= 40) return "D";
  return "F";
};

function ExamResultsTab({students, teachers, examResults, saveExamResults, userProfile, currentUser, logAction}) {
  const role = String(userProfile?.role || "staff").toLowerCase();
  const isAdmin = roleIsElevated(role);
  const isTeacher = role === "teacher";
  const isStudent = role === "student";
  const isParent = role === "parent";
  const teacherAssignment = getTeacherAssignment(teachers, userProfile, currentUser);
  const canEditResults = isAdmin || (isTeacher && !!teacherAssignment.cls);

  const [cls, setCls] = useState(CLASSES[9] || CLASSES[0]);
  const [sec, setSec] = useState("A");
  const [examType, setExamType] = useState("Mid-Term");
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [studentId, setStudentId] = useState("");
  const [marks, setMarks] = useState("");
  const [maxMarks, setMaxMarks] = useState("100");
  const [view, setView] = useState("class");

  const clean = (v) => String(v || "").trim().toLowerCase();
  const linkKey = clean(userProfile?.linkedStudentId || userProfile?.studentId || userProfile?.childStudentId || userProfile?.childId || userProfile?.admNo || "");

  const linkedStudent = useMemo(() => {
    if (!isStudent && !isParent) return null;
    return findOwnStudentRecord(students, userProfile, currentUser);
  }, [students, isStudent, isParent, userProfile, currentUser]);

  useEffect(() => {
    if (linkedStudent) {
      setCls(linkedStudent.cls || cls);
      setSec(linkedStudent.sec || sec);
    }
  }, [linkedStudent]);

  const visibleResults = useMemo(() => {
    if (isAdmin) return examResults;

    if (isTeacher) {
      const teacherClass = teacherAssignment.cls;
      const teacherSection = teacherAssignment.sec;
      return examResults.filter((r) => {
        const classOk = teacherClass ? r.cls === teacherClass : false;
        const sectionOk = teacherSection ? r.sec === teacherSection : true;
        return classOk && sectionOk;
      });
    }

    if (isStudent || isParent) {
      if (!linkedStudent) return [];
      const allowedKeys = getStudentIdentityKeys(linkedStudent, userProfile, currentUser).map(clean);
      return examResults.filter((r) => {
        const keys = [r.studentId, r.admNo, r.studentAdmNo, r.studentUid, r.linkedUserUid].map(clean);
        return keys.some((k) => k && allowedKeys.includes(k));
      });
    }

    return [];
  }, [examResults, isAdmin, isTeacher, isStudent, isParent, linkedStudent, linkKey, userProfile, teacherAssignment.cls, teacherAssignment.sec]);

  const classStudents = useMemo(() => {
    return students
      .filter((s) => s.cls === cls && s.sec === sec)
      .sort((a,b)=>String(a.roll || "").localeCompare(String(b.roll || ""), undefined, {numeric:true}));
  }, [students, cls, sec]);

  useEffect(() => {
    if (!canEditResults) return;
    if (!studentId && classStudents[0]) setStudentId(classStudents[0].id);
    if (studentId && !classStudents.some((s) => s.id === studentId)) setStudentId(classStudents[0]?.id || "");
  }, [classStudents, studentId, canEditResults]);

  const filteredResults = useMemo(() => {
    return visibleResults.filter((r) =>
      (isStudent || isParent ? true : r.cls === cls && r.sec === sec) &&
      r.examType === examType &&
      (view === "subject" ? r.subject === subject : true)
    );
  }, [visibleResults, cls, sec, examType, subject, view, isStudent, isParent]);

  const subjectSummary = useMemo(() => {
    const map = {};
    filteredResults.forEach((r) => {
      if (!map[r.subject]) map[r.subject] = { subject: r.subject, count: 0, totalPct: 0, pass: 0, top: 0 };
      const pct = Number(r.percentage || 0);
      map[r.subject].count += 1;
      map[r.subject].totalPct += pct;
      map[r.subject].pass += pct >= 40 ? 1 : 0;
      map[r.subject].top = Math.max(map[r.subject].top, Number(r.marksObtained || 0));
    });
    return Object.values(map).map((x) => ({
      Subject: x.subject,
      Students: x.count,
      AverageValue: x.count ? Math.round(x.totalPct / x.count) : 0,
      Average: x.count ? `${Math.round(x.totalPct / x.count)}%` : "0%",
      PassPercent: x.count ? `${Math.round((x.pass / x.count) * 100)}%` : "0%",
      TopMarks: x.top,
    }));
  }, [filteredResults]);

  const studentSummary = useMemo(() => {
    const map = {};
    filteredResults.forEach((r) => {
      if (!map[r.studentId]) map[r.studentId] = { name: r.studentName, roll: r.roll || "", total: 0, max: 0, subjects: 0 };
      map[r.studentId].total += Number(r.marksObtained || 0);
      map[r.studentId].max += Number(r.maxMarks || 0);
      map[r.studentId].subjects += 1;
    });
    return Object.values(map)
      .map((x) => {
        const pct = x.max ? Math.round((x.total / x.max) * 100) : 0;
        return { Name: x.name, Roll: x.roll, Subjects: x.subjects, Total: x.total, Max: x.max, Percentage: `${pct}%`, Grade: calcGrade(pct), Result: pct >= 40 ? "Pass" : "Fail", _pct: pct };
      })
      .sort((a,b)=>b._pct-a._pct)
      .map((x, i) => ({ Rank: i + 1, Name: x.Name, Roll: x.Roll, Subjects: x.Subjects, Total: x.Total, Max: x.Max, Percentage: x.Percentage, Grade: x.Grade, Result: x.Result }));
  }, [filteredResults]);

  const addOrUpdateResult = async () => {
    if (!canEditResults) return alert("Only principal/admin or allotted class teacher can add or update results.");
    if (isTeacher && (cls !== teacherAssignment.cls || sec !== (teacherAssignment.sec || "A"))) {
      alert("Teachers can add/update results only for their allotted class and section.");
      return;
    }
    const student = students.find((s) => s.id === studentId);
    const m = Number(marks);
    const mx = Number(maxMarks);
    if (!student || !subject || !examType || Number.isNaN(m) || Number.isNaN(mx) || mx <= 0) {
      alert("Please select student/subject/exam and enter valid marks.");
      return;
    }
    if (m < 0 || m > mx) {
      alert("Marks obtained must be between 0 and maximum marks.");
      return;
    }
    const pct = Math.round((m / mx) * 100);
    const id = `${examType}_${student.id}_${subject}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const row = { id, studentId: student.id, studentName: student.name, roll: student.roll || "", cls: student.cls, sec: student.sec, examType, subject, marksObtained: m, maxMarks: mx, percentage: pct, grade: calcGrade(pct), result: pct >= 40 ? "Pass" : "Fail", createdAt: new Date().toISOString(), updatedBy: currentUser?.email || "" };
    const next = [row, ...examResults.filter((r) => r.id !== id)];
    await saveExamResults(next);
    await logAction?.("Exam result saved", { resultId: id, studentId: student.id, subject, examType, marksObtained: m, maxMarks: mx });
    setMarks("");
  };

  const deleteResult = async (id) => {
    if (!canEditResults) return alert("Only principal/admin or allotted class teacher can delete results.");
    const existing = examResults.find((r) => r.id === id);
    if (isTeacher && existing && (existing.cls !== teacherAssignment.cls || existing.sec !== (teacherAssignment.sec || "A"))) {
      alert("Teachers can delete results only for their allotted class and section.");
      return;
    }
    if (!window.confirm("Delete this result?")) return;
    await saveExamResults(examResults.filter((r) => r.id !== id));
    await logAction?.("Exam result deleted", { resultId: id });
  };

  const sendResultWhatsApp = (r) => {
    const student = students.find((s) => s.id === r.studentId) || {};
    const phone = String(student.parentPhone || student.fatherPhone || student.motherPhone || student.phone || student.altPhone || "").replace(/\D/g, "");
    if (!phone) {
      alert("No parent/student phone number found for this student.");
      return;
    }
    const msg = `GNSS Result Update\nStudent: ${r.studentName}\nClass: ${r.cls}-${r.sec}\nExam: ${r.examType}\nSubject: ${r.subject}\nMarks: ${r.marksObtained}/${r.maxMarks}\nPercentage: ${r.percentage}%\nGrade: ${r.grade}\nResult: ${r.result}`;
    const finalPhone = phone.length === 10 ? `91${phone}` : phone;
    window.open(`https://wa.me/${finalPhone}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  const exportRows = () => filteredResults.map((r) => ({ Exam: r.examType, Class: `${r.cls}-${r.sec}`, Roll: r.roll || "", Student: r.studentName, Subject: r.subject, Marks: r.marksObtained, MaxMarks: r.maxMarks, Percentage: `${r.percentage}%`, Grade: r.grade, Result: r.result }));
  const exportCsv = () => downloadCsvFile(`exam_results_${cls}_${sec}_${examType}.csv`, exportRows());
  const exportPdf = () => printReportPdf(`Exam Results — ${cls}-${sec} ${examType}`, exportRows());

  const avgPct = filteredResults.length ? Math.round(filteredResults.reduce((sum, r) => sum + Number(r.percentage || 0), 0) / filteredResults.length) : 0;
  const passPct = filteredResults.length ? Math.round((filteredResults.filter((r)=>Number(r.percentage || 0) >= 40).length / filteredResults.length) * 100) : 0;
  const topResult = filteredResults.reduce((best, r) => Number(r.percentage || 0) > Number(best?.percentage || -1) ? r : best, null);
  const chartMax = Math.max(100, ...subjectSummary.map((x)=>x.AverageValue || 0));

  if ((isStudent || isParent) && !linkedStudent && filteredResults.length === 0) {
    return (
      <div className="card" style={{padding:24,border:"1px solid #fed7aa",background:"#fff7ed"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:800,color:"#9a3412"}}>Result account not linked</div>
        <div style={{fontSize:13,fontWeight:700,color:"#9a3412",marginTop:6}}>Your account is {role}. Ask admin to set your linkedStudentId / childStudentId to your Student ID or Admission Number.</div>
      </div>
    );
  }

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <div>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:23,fontWeight:800,color:"#0f172a"}}>Exam Results</div>
          <div style={{fontSize:12,color:"#64748b",fontWeight:700,marginTop:2}}>{isStudent ? "Student view: only your own results are visible." : isParent ? "Parent view: only linked child results are visible." : "Class-wise and subject-wise marks, percentages, grades and reports."}</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <button className="btn-g" onClick={exportCsv}>📅 Export Excel/CSV</button>
          <button className="btn-p" onClick={exportPdf}>📄 Export PDF</button>
        </div>
      </div>

      {!isStudent && !isParent && (
        <div className="card" style={{padding:16,display:"grid",gridTemplateColumns:"repeat(6,minmax(130px,1fr))",gap:12,alignItems:"end"}}>
          <F.sel label="Class" value={cls} disabled={isTeacher && !isAdmin} onChange={(e)=>setCls(e.target.value)}>{CLASSES.map(c=><option key={c}>{c}</option>)}</F.sel>
          <F.sel label="Section" value={sec} disabled={isTeacher && !isAdmin} onChange={(e)=>setSec(e.target.value)}>{SECTIONS.map(s=><option key={s}>{s}</option>)}</F.sel>
          <F.sel label="Exam" value={examType} onChange={(e)=>setExamType(e.target.value)}>{EXAM_TYPES.map(x=><option key={x}>{x}</option>)}</F.sel>
          <F.sel label="Subject" value={subject} onChange={(e)=>setSubject(e.target.value)}>{SUBJECTS.map(x=><option key={x}>{x}</option>)}</F.sel>
          <button className={`tab-pill ${view === "class" ? "on" : ""}`} onClick={()=>setView("class")}>Class-wise</button>
          <button className={`tab-pill ${view === "subject" ? "on" : ""}`} onClick={()=>setView("subject")}>Subject-wise</button>
        </div>
      )}

      <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(150px,1fr))",gap:12}}>
        {[["Records",filteredResults.length,"#1e3a5f","#eff6ff"],["Average",`${avgPct}%`,avgPct>=60?"#16a34a":"#d97706",avgPct>=60?"#f0fdf4":"#fffbeb"],["Pass %",`${passPct}%`,passPct>=75?"#16a34a":"#dc2626",passPct>=75?"#f0fdf4":"#fef2f2"],["Topper",topResult?`${topResult.studentName} (${topResult.percentage}%)`:"—","#6b21a8","#f3e8ff"]].map(([l,v,c,bg])=>(
          <div key={l} className="card" style={{padding:16,background:bg}}>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:24,fontWeight:800,color:c,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{v}</div>
            <div style={{fontSize:11,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:".05em"}}>{l}</div>
          </div>
        ))}
      </div>

      {canEditResults && (
        <div className="card" style={{padding:18}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:17,fontWeight:800,color:"#0f172a",marginBottom:14}}>Add / Update Marks</div>
          <div style={{display:"grid",gridTemplateColumns:"2fr 1fr 1fr 1fr auto",gap:12,alignItems:"end"}}>
            <F.sel label="Student" value={studentId} onChange={(e)=>setStudentId(e.target.value)}>{classStudents.map((s)=><option key={s.id} value={s.id}>{s.roll ? `${s.roll}. ` : ""}{s.name}</option>)}</F.sel>
            <F.input label="Marks" type="number" value={marks} onChange={(e)=>setMarks(e.target.value)} placeholder="85" />
            <F.input label="Max" type="number" value={maxMarks} onChange={(e)=>setMaxMarks(e.target.value)} placeholder="100" />
            <div style={{fontSize:12,fontWeight:800,color:"#64748b",paddingBottom:9}}>Grade auto</div>
            <button className="btn-p" onClick={addOrUpdateResult} disabled={!classStudents.length}>Save Result</button>
          </div>
          {!classStudents.length && <div style={{fontSize:12,color:"#dc2626",fontWeight:700,marginTop:10}}>No students found for selected class and section.</div>}
        </div>
      )}

      <div className="card" style={{padding:18}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:800,color:"#0f172a",marginBottom:12}}>📊 Subject Analytics</div>
        {subjectSummary.length === 0 ? <div style={{fontSize:12,color:"#94a3b8",fontWeight:700}}>No analytics data yet.</div> : subjectSummary.map((s)=>(
          <div key={s.Subject} style={{display:"grid",gridTemplateColumns:"130px 1fr 54px",gap:10,alignItems:"center",marginBottom:10}}>
            <div style={{fontSize:12,fontWeight:800,color:"#475569",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{s.Subject}</div>
            <div style={{height:12,background:"#e2e8f0",borderRadius:999,overflow:"hidden"}}><div style={{width:`${Math.min(100, Math.round((s.AverageValue / chartMax) * 100))}%`,height:"100%",background:"linear-gradient(135deg,#1e3a5f,#2563eb)",borderRadius:999}} /></div>
            <div style={{fontSize:12,fontWeight:900,color:"#1e3a5f",textAlign:"right"}}>{s.Average}</div>
          </div>
        ))}
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1.2fr .8fr",gap:16}}>
        <div className="card" style={{overflow:"hidden"}}>
          <div style={{padding:"13px 18px",borderBottom:"1px solid #f1f5f9",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:800,color:"#0f172a"}}>Result Records</div>
            <div style={{fontSize:12,color:"#64748b",fontWeight:700}}>{filteredResults.length} marks entries</div>
          </div>
          {filteredResults.length === 0 ? <div style={{padding:42,textAlign:"center",color:"#94a3b8",fontWeight:700}}>No results found.</div> : (
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <thead><tr style={{background:"#f8fafc"}}>{["Student","Subject","Marks","%","Grade","Share", canEditResults ? "" : null].filter(Boolean).map(h=><th key={h} style={{padding:"10px 12px",fontSize:11,color:"#94a3b8",textTransform:"uppercase",textAlign:h===""?"center":"left"}}>{h}</th>)}</tr></thead>
              <tbody>{filteredResults.map((r)=>(
                <tr key={r.id} className="tr" style={{borderBottom:"1px solid #f1f5f9"}}>
                  <td style={{padding:"11px 12px",fontSize:13,fontWeight:800,color:"#0f172a"}}>{r.roll ? `${r.roll}. ` : ""}{r.studentName}</td>
                  <td style={{padding:"11px 12px",fontSize:12,color:"#64748b",fontWeight:700}}>{r.subject}</td>
                  <td style={{padding:"11px 12px",fontSize:12,fontWeight:800}}>{r.marksObtained}/{r.maxMarks}</td>
                  <td style={{padding:"11px 12px",fontSize:12,fontWeight:900,color:r.percentage>=40?"#16a34a":"#dc2626"}}>{r.percentage}%</td>
                  <td style={{padding:"11px 12px"}}><Tag label={r.grade} color={r.percentage>=40?"#166534":"#991b1b"} bg={r.percentage>=40?"#dcfce7":"#fee2e2"}/></td>
                  <td style={{padding:"11px 12px"}}><button className="btn-g" style={{padding:"5px 9px",fontSize:12}} onClick={()=>sendResultWhatsApp(r)}><Icon n="wa" s={13}/> WhatsApp</button></td>
                  {canEditResults && <td style={{padding:"11px 12px",textAlign:"center"}}><button className="btn-d" style={{padding:"5px 9px",fontSize:12}} onClick={()=>deleteResult(r.id)}><Icon n="trash" s={13}/></button></td>}
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>

        <div className="card" style={{padding:18,display:"flex",flexDirection:"column",gap:16}}>
          <div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:800,color:"#0f172a",marginBottom:8}}>Subject Summary</div>
            {subjectSummary.length === 0 ? <div style={{fontSize:12,color:"#94a3b8",fontWeight:700}}>No subject data.</div> : subjectSummary.map((s)=>(
              <div key={s.Subject} style={{display:"grid",gridTemplateColumns:"1fr auto",gap:8,padding:"9px 0",borderBottom:"1px solid #f1f5f9"}}>
                <div><div style={{fontSize:13,fontWeight:800,color:"#0f172a"}}>{s.Subject}</div><div style={{fontSize:11,color:"#94a3b8",fontWeight:700}}>{s.Students} students · Pass {s.PassPercent}</div></div>
                <div style={{fontSize:13,fontWeight:900,color:"#1e3a5f"}}>{s.Average}</div>
              </div>
            ))}
          </div>

          {!isStudent && !isParent && (
            <div>
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:800,color:"#0f172a",marginBottom:8}}>Class Ranking</div>
              {studentSummary.slice(0, 8).map((s)=>(
                <div key={s.Name+s.Roll} style={{display:"grid",gridTemplateColumns:"28px 1fr auto",gap:8,padding:"8px 0",borderBottom:"1px solid #f1f5f9",alignItems:"center"}}>
                  <div style={{fontWeight:900,color:"#64748b"}}>#{s.Rank}</div>
                  <div><div style={{fontSize:13,fontWeight:800,color:"#0f172a"}}>{s.Name}</div><div style={{fontSize:11,color:"#94a3b8",fontWeight:700}}>{s.Subjects} subjects · {s.Grade}</div></div>
                  <div style={{fontSize:13,fontWeight:900,color:s.Result==="Pass"?"#16a34a":"#dc2626"}}>{s.Percentage}</div>
                </div>
              ))}
              {studentSummary.length === 0 && <div style={{fontSize:12,color:"#94a3b8",fontWeight:700}}>No ranking data.</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ANNOUNCEMENTS
═══════════════════════════════════════════════════════════════ */
const ANN_META={Holiday:{icon:"🏖️",color:"#92400e",bg:"#fef3c7",border:"#fcd34d"},
  "Cultural Event":{icon:"🎭",color:"#4c1d95",bg:"#ede9fe",border:"#c4b5fd"},
  Exam:{icon:"📝",color:"#7f1d1d",bg:"#fee2e2",border:"#fca5a5"},
  PTM:{icon:"👨‍👩‍👧",color:"#064e3b",bg:"#d1fae5",border:"#6ee7b7"},
  Sports:{icon:"🏅",color:"#1e3a5f",bg:"#dbeafe",border:"#93c5fd"},
  Emergency:{icon:"🚨",color:"#881337",bg:"#ffe4e6",border:"#fda4af"},
  General:{icon:"📢",color:"#1e3a5f",bg:"#f0f9ff",border:"#7dd3fc"}};

function AnnouncementsTab({announcements,saveAnnouncements}) {
  const [modal,setModal]=useState(false);
  const [form,setForm]=useState({title:"",type:"General",date:"",endDate:"",description:"",pinned:false,target:"All Classes"});
  const s=(k,v)=>setForm(p=>({...p,[k]:v}));
  const sorted=[...announcements].sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0)||new Date(b.createdAt||b.date)-new Date(a.createdAt||a.date));

  const save=async()=>{
    if(!form.title||!form.date){alert("Title and Date are required.");return;}
    await saveAnnouncements([{...form,id:"a"+Date.now(),createdAt:todayStr},...announcements]);
    setForm({title:"",type:"General",date:"",endDate:"",description:"",pinned:false,target:"All Classes"});
    setModal(false);
  };
  const del=async(id)=>{if(!window.confirm("Delete?"))return;await saveAnnouncements(announcements.filter(a=>a.id!==id));};
  const togglePin=async(id)=>await saveAnnouncements(announcements.map(a=>a.id===id?{...a,pinned:!a.pinned}:a));

  return (
    <div style={{display:"flex",flexDirection:"column",gap:12}}>
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <button className="btn-p" onClick={()=>setModal(true)}><Icon n="plus" s={15}/>New Announcement</button>
      </div>
      {sorted.map(a=>{
        const m=ANN_META[a.type]||ANN_META.General;
        return (
          <div key={a.id} style={{background:m.bg,border:`1.5px solid ${m.border}`,borderRadius:14,padding:"16px 18px"}}>
            <div style={{display:"flex",alignItems:"flex-start",gap:13}}>
              <div style={{fontSize:26,lineHeight:1,flexShrink:0}}>{m.icon}</div>
              <div style={{flex:1}}>
                <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:5}}>
                  <span style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:700,color:m.color}}>{a.title}</span>
                  <Tag label={a.type} color={m.color} bg={m.border+"55"}/>
                  {a.pinned&&<Tag label="📌 Pinned" color="#7f1d1d" bg="#fee2e2"/>}
                </div>
                <div style={{fontSize:11.5,fontWeight:700,color:m.color,opacity:.8,marginBottom:6}}>
                  📅 {new Date(a.date+"T00:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"})}
                  {a.endDate&&` – ${new Date(a.endDate+"T00:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"})}`}
                  {a.target&&<span style={{marginLeft:10}}>🎯 {a.target}</span>}
                </div>
                <div style={{fontSize:13.5,color:m.color,lineHeight:1.6}}>{a.description}</div>
              </div>
              <div style={{display:"flex",gap:6,flexShrink:0}}>
                <button className="btn-g" style={{padding:"6px 10px"}} onClick={()=>togglePin(a.id)} title="Toggle Pin"><Icon n="pin" s={14}/></button>
                <button className="btn-d" style={{padding:"6px 10px"}} onClick={()=>del(a.id)}><Icon n="trash" s={14}/></button>
              </div>
            </div>
          </div>
        );
      })}
      {announcements.length===0&&<div className="card" style={{textAlign:"center",padding:48,color:"#94a3b8",fontSize:14}}>No announcements yet. Create one!</div>}

      {modal&&(
        <Modal onClose={()=>setModal(false)}>
          <MHead title="New Announcement" onClose={()=>setModal(false)}/>
          <div style={{padding:"18px 26px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
            <F.input label="Title *" full value={form.title} onChange={e=>s("title",e.target.value)} placeholder="e.g. Diwali Holidays"/>
            <F.sel label="Type" value={form.type} onChange={e=>s("type",e.target.value)}>{ANN_TYPES.map(t=><option key={t}>{t}</option>)}</F.sel>
            <F.input label="Target Classes" value={form.target} onChange={e=>s("target",e.target.value)} placeholder="e.g. All Classes"/>
            <F.input label="Date *" type="date" value={form.date} onChange={e=>s("date",e.target.value)}/>
            <F.input label="End Date (if range)" type="date" value={form.endDate} onChange={e=>s("endDate",e.target.value)}/>
            <F.text label="Description" full value={form.description} onChange={e=>s("description",e.target.value)} placeholder="Full details of the announcement…"/>
            <label style={{display:"flex",alignItems:"center",gap:8,fontSize:14,fontWeight:600,color:"#475569",cursor:"pointer",gridColumn:"1/-1"}}>
              <input type="checkbox" checked={form.pinned} onChange={e=>s("pinned",e.target.checked)}/>
              Pin to Dashboard (shows prominently)
            </label>
          </div>
          <MFoot onClose={()=>setModal(false)} onSave={save} saveLabel="Post Announcement"/>
        </Modal>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SETTINGS — Custom Fields Manager + DB Actions
═══════════════════════════════════════════════════════════════ */
function SettingsTab({cfDefs,saveCfDefs,students,teachers,staff,announcements}) {
  const [newField,setNewField]=useState({label:"",type:"text",placeholder:""});
  const addField=async()=>{
    if(!newField.label){alert("Field label required.");return;}
    await saveCfDefs([...cfDefs,{...newField,id:"cf"+Date.now()}]);
    setNewField({label:"",type:"text",placeholder:""});
  };
  const delField=async(id)=>{if(!window.confirm("Remove this custom field?"))return;await saveCfDefs(cfDefs.filter(f=>f.id!==id));};

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20,maxWidth:720}}>
      {/* DB Stats */}
      <div className="card" style={{padding:"18px 20px"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:700,color:"#0f172a",marginBottom:14}}>📊 Database Overview</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12}}>
          {[["Students",students.length,"#1e3a5f","#eff6ff"],["Teachers",teachers.length,"#065f46","#ecfdf5"],["Staff",staff.length,"#6b21a8","#f3e8ff"],["Notices",announcements.length,"#b45309","#fef3c7"]].map(([l,v,c,bg])=>(
            <div key={l} style={{background:bg,borderRadius:10,padding:"12px 14px"}}>
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:26,fontWeight:800,color:c}}>{v}</div>
              <div style={{fontSize:11,fontWeight:700,color:c,opacity:.8}}>{l} Records</div>
            </div>
          ))}
        </div>
        <div style={{marginTop:12,fontSize:12,color:"#64748b",fontWeight:600}}>✅ All data is saved automatically to the browser's persistent storage. Records survive page refreshes.</div>
      </div>

      {/* Custom Fields for Staff */}
      <div className="card" style={{padding:"18px 20px"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:700,color:"#0f172a",marginBottom:4}}>⚙️ Custom Fields for Staff</div>
        <div style={{fontSize:13,color:"#64748b",marginBottom:16}}>Define additional fields to capture on every staff member's profile (e.g. Emergency Contact, Aadhaar No, Bank Account, PF No).</div>

        {cfDefs.length>0&&(
          <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:16}}>
            {cfDefs.map(f=>(
              <div key={f.id} style={{display:"flex",alignItems:"center",gap:12,background:"#f8fafc",borderRadius:10,padding:"10px 14px",border:"1.5px solid #e2e8f0"}}>
                <div style={{flex:1}}>
                  <div style={{fontWeight:700,fontSize:13,color:"#0f172a"}}>{f.label}</div>
                  <div style={{fontSize:11,color:"#94a3b8",fontWeight:600}}>Type: {f.type} · Placeholder: {f.placeholder||"—"}</div>
                </div>
                <button className="btn-d" style={{padding:"5px 10px"}} onClick={()=>delField(f.id)}><Icon n="trash" s={13}/></button>
              </div>
            ))}
          </div>
        )}

        <div style={{background:"#f8fafc",borderRadius:12,padding:"16px",border:"1.5px dashed #cbd5e1"}}>
          <div style={{fontSize:12,fontWeight:700,color:"#475569",marginBottom:10,textTransform:"uppercase",letterSpacing:".05em"}}>Add New Custom Field</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,marginBottom:12}}>
            <F.input label="Field Label *" value={newField.label} onChange={e=>setNewField(p=>({...p,label:e.target.value}))} placeholder="e.g. Emergency Contact"/>
            <F.sel label="Type" value={newField.type} onChange={e=>setNewField(p=>({...p,type:e.target.value}))}><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option></F.sel>
            <F.input label="Placeholder" value={newField.placeholder} onChange={e=>setNewField(p=>({...p,placeholder:e.target.value}))} placeholder="e.g. Name & Phone"/>
          </div>
          <button className="btn-p" onClick={addField}><Icon n="plus" s={15}/>Add Custom Field</button>
        </div>
      </div>

      {/* School Info */}
      <div className="card" style={{padding:"18px 20px"}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:700,color:"#0f172a",marginBottom:14}}>🏫 School Information</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
          {[["School Name","Guru Nanak Sr. Sec School"],["Location","Sangoha, Karnal, Haryana"],["Affiliation","ICSE (Council for the Indian School Certificate Examinations)"],["Established","1985"],["Contact","0184-2690XXX"],["Academic Year","2024 – 2025"]].map(([l,v])=>(
            <div key={l}>
              <div style={{fontSize:11,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".05em",marginBottom:3}}>{l}</div>
              <div style={{fontSize:14,fontWeight:600,color:"#0f172a"}}>{v}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
