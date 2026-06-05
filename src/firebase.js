// Import Firebase
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBL0VgvJie1zRGR1e2rtUtwuYe5aGJjgao",
  authDomain: "school-app-e3448.firebaseapp.com",
  projectId: "school-app-e3448",
  storageBucket: "school-app-e3448.firebasestorage.app",
  messagingSenderId: "728429419434",
  appId: "1:728429419434:web:ee42dc1edf5730dc8069d3"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);   // ✅ MUST EXIST
export const db = getFirestore(app);